package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/big"
	"mime"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// CodeSender sends one short-lived sign-in code. Implementations must not log
// the recipient, SMTP conversation or code. The local server leaves it nil.
type CodeSender interface {
	SendCode(ctx context.Context, address, code string) error
}

// EmailDelivery is an explicit dependency of New. No mail is sent during startup.
type EmailDelivery struct {
	Sender CodeSender
	Key    []byte
}

func (s *server) installEmail(email []EmailDelivery) {
	if !s.cfg.Email || len(email) != 1 || email[0].Sender == nil || len(email[0].Key) < 32 {
		return
	}
	s.mailer = email[0].Sender
	s.emailKey = append([]byte(nil), email[0].Key...)
}

func (EmailDelivery) Format(state fmt.State, _ rune) {
	_, _ = io.WriteString(state, "email delivery (redacted)")
}

var (
	dnsLabel       = regexp.MustCompile(`^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$`)
	codePattern    = regexp.MustCompile(`^[0-9]{8}$`)
	errEmailConfig = errors.New("email login disabled or incomplete configuration")
	errDelivery    = errors.New("email delivery failed")
)

func hostName(name string) bool {
	if len(name) > 253 || !strings.Contains(name, ".") || net.ParseIP(name) != nil {
		return false
	}
	for _, part := range strings.Split(name, ".") {
		if !dnsLabel.MatchString(part) {
			return false
		}
	}
	return true
}

func mailbox(raw string) (string, bool) {
	if strings.ContainsAny(raw, "\r\n\x00") {
		return "", false
	}
	raw = strings.TrimSpace(raw)
	if len(raw) > 254 {
		return "", false
	}
	addr, err := mail.ParseAddress(raw)
	if err != nil || addr.Address != raw {
		return "", false
	}
	local, domain, ok := strings.Cut(raw, "@")
	if !ok || len(local) > 64 || !hostName(domain) {
		return "", false
	}
	// Only the domain is case-insensitive. Avoid merging two different local parts.
	return local + "@" + strings.ToLower(domain), true
}

func (s *server) emailDigest(id uuid.UUID, address, code string) []byte {
	mac := hmac.New(sha256.New, s.emailKey)
	mac.Write(id[:])
	mac.Write([]byte(address))
	mac.Write([]byte{0})
	mac.Write([]byte(code))
	return mac.Sum(nil)
}

func (s *server) emailAllowed(w http.ResponseWriter, r *http.Request, kind string, burst int) bool {
	if s.mailer == nil || len(s.emailKey) < 32 {
		fail(w, http.StatusServiceUnavailable)
		return false
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	if !s.allow("email:"+kind+":"+ip, burst) {
		fail(w, http.StatusTooManyRequests)
		return false
	}
	return true
}

func (s *server) emailStart(w http.ResponseWriter, r *http.Request) {
	if !s.emailAllowed(w, r, "request", 10) {
		return
	}
	var input struct {
		Email string `json:"email"`
	}
	if !read(r, &input) {
		fail(w, 400)
		return
	}
	address, ok := mailbox(input.Email)
	if !ok {
		fail(w, 400)
		return
	}
	if !s.allow("smtp:global", 90) || !s.allow("mailbox:"+string(s.emailDigest(uuid.Nil, strings.ToLower(address), "")), 3) {
		fail(w, 429)
		return
	}
	n, err := rand.Int(rand.Reader, big.NewInt(100000000))
	if err != nil {
		fail(w, 500)
		return
	}
	code := fmt.Sprintf("%08d", n.Int64())
	id := uuid.New()
	_, err = s.pool.Exec(r.Context(), `INSERT INTO auth_challenges(id,destination,digest,expires_at)
 VALUES ($1,$2,$3,now()+interval '10 minutes')`, id, address, s.emailDigest(id, address, code))
	if err != nil {
		fail(w, 500)
		return
	}
	// SMTP runs outside a transaction. Never expose SMTP errors or mailbox
	// existence. A failed delivery invalidates this exact challenge.
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	if err = s.mailer.SendCode(ctx, address, code); err != nil {
		// Provider replies may contain the recipient. Log only the local request ID.
		slog.Warn("login email delivery failed", "requestId", w.Header().Get("X-Request-ID"))
		clean, stop := context.WithTimeout(context.WithoutCancel(r.Context()), 2*time.Second)
		defer stop()
		if _, err = s.pool.Exec(clean, "DELETE FROM auth_challenges WHERE id=$1", id); err != nil {
			fail(w, 503)
			return
		}
	}
	send(w, http.StatusAccepted, obj{"challengeId": id})
}

func (s *server) emailVerify(w http.ResponseWriter, r *http.Request) {
	if !s.emailAllowed(w, r, "verify", 30) {
		return
	}
	var input struct {
		ID   uuid.UUID `json:"challengeId"`
		Code string    `json:"code"`
	}
	if !read(r, &input) || input.ID == uuid.Nil || !codePattern.MatchString(input.Code) {
		fail(w, 400)
		return
	}
	ctx := r.Context()
	var confirmed string
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var address string
		var digest []byte
		// The row lock serializes competing submissions, including wrong guesses.
		err := tx.QueryRow(ctx, `SELECT destination,digest FROM auth_challenges
   WHERE id=$1 AND expires_at>clock_timestamp() AND attempts<5 FOR UPDATE`, input.ID).Scan(&address, &digest)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if !hmac.Equal(digest, s.emailDigest(input.ID, address, input.Code)) {
			// Commit this attempt even though the HTTP response will be unauthorized.
			_, err = tx.Exec(ctx, "UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1", input.ID)
			return err
		}
		deleted, err := tx.Exec(ctx, "DELETE FROM auth_challenges WHERE id=$1 AND expires_at>clock_timestamp()", input.ID)
		if err != nil {
			return err
		}
		if deleted.RowsAffected() == 1 {
			confirmed = address
		}
		return nil
	})
	if err != nil {
		fail(w, 500)
		return
	}
	if confirmed == "" {
		fail(w, 401)
		return
	}
	// Consume first. If session creation fails a fresh code is required.
	s.createSession(w, r, "email", confirmed)
}

type smtpSender struct {
	host, port, user, password, from string
}

func (smtpSender) Format(state fmt.State, _ rune) {
	_, _ = io.WriteString(state, "smtp sender (redacted)")
}

// SMTPFromEnv validates configuration without connecting to a provider.
// Use an independent high-entropy code key, never the SMTP password.
func SMTPFromEnv() (CodeSender, []byte, error) {
	key := []byte(os.Getenv("EMAIL_CODE_KEY"))
	from, ok := mailbox(os.Getenv("SMTP_FROM"))
	c := smtpSender{host: os.Getenv("SMTP_HOST"), port: os.Getenv("SMTP_PORT"), user: os.Getenv("SMTP_USER"), password: os.Getenv("SMTP_PASSWORD"), from: from}
	if os.Getenv("SMTP_ENABLED") != "true" || !ok || len(key) < 32 || strings.TrimSpace(string(key)) != string(key) || string(key) == c.password || !hostName(c.host) ||
		c.port != "465" && c.port != "587" || strings.TrimSpace(c.user) == "" || strings.TrimSpace(c.password) == "" || strings.ContainsAny(c.user+c.password, "\x00\r\n") {
		return nil, nil, errEmailConfig
	}
	return c, key, nil
}

func (s smtpSender) SendCode(ctx context.Context, address, code string) error {
	to, ok := mailbox(address)
	if !ok || !codePattern.MatchString(code) {
		return errDelivery
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	if s.port != "465" && s.port != "587" {
		return errEmailConfig
	}
	target := net.JoinHostPort(s.host, s.port)
	var d net.Dialer
	conn, err := d.DialContext(ctx, "tcp", target)
	if err != nil {
		return errDelivery
	}
	defer conn.Close()
	return s.deliver(ctx, conn, &tls.Config{ServerName: s.host, MinVersion: tls.VersionTLS12}, to, code)
}

// Do not issue AUTH or an envelope command until the certificate is verified.
func (s smtpSender) deliver(ctx context.Context, socket net.Conn, secure *tls.Config, to, code string) error {
	conn := socket
	stop := context.AfterFunc(ctx, func() { socket.Close() })
	defer stop()
	deadline, _ := ctx.Deadline()
	if conn.SetDeadline(deadline) != nil {
		return errDelivery
	}
	if s.port == "465" {
		secureConn := tls.Client(conn, secure)
		if err := secureConn.HandshakeContext(ctx); err != nil {
			return errDelivery
		}
		conn = secureConn
	}
	c, err := smtp.NewClient(conn, s.host)
	if err != nil {
		return errDelivery
	}
	defer c.Close()
	_, domain, _ := strings.Cut(s.from, "@")
	if c.Hello(domain) != nil {
		return errDelivery
	}
	if s.port == "587" {
		if advertised, _ := c.Extension("STARTTLS"); !advertised || c.StartTLS(secure) != nil {
			return errDelivery
		}
	}
	state, encrypted := c.TLSConnectionState()
	if !encrypted || len(state.VerifiedChains) == 0 {
		return errDelivery
	}
	if c.Auth(smtp.PlainAuth("", s.user, s.password, s.host)) != nil || c.Mail(s.from) != nil || c.Rcpt(to) != nil {
		return errDelivery
	}
	writer, err := c.Data()
	if err != nil {
		return errDelivery
	}
	message := code + " — ваш код для входа в ALTER.\r\n\r\nОн действует 10 минут. Никому его не сообщайте.\r\nЕсли вы не пытались войти на bostoncrew.ru, просто удалите это письмо.\r\n"
	encoded := base64.StdEncoding.EncodeToString([]byte(message))
	subject := mime.BEncoding.Encode("utf-8", "Код для входа в ALTER")
	msg := "From: ALTER <" + s.from + ">\r\nTo: " + to + "\r\nDate: " + time.Now().UTC().Format(time.RFC1123Z) + "\r\nMessage-ID: <" + uuid.NewString() + "@" + domain + ">\r\nSubject: " + subject + "\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
	for len(encoded) > 76 {
		msg += encoded[:76] + "\r\n"
		encoded = encoded[76:]
	}
	msg += encoded + "\r\n"
	if _, err = io.WriteString(writer, msg); err != nil {
		return errDelivery
	}
	if err = writer.Close(); err != nil {
		return errDelivery
	}
	// DATA was accepted. Closing the connection must not trigger a retry.
	return nil
}
