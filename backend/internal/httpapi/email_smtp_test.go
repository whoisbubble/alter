package httpapi

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"net/textproto"
	"strings"
	"testing"
	"time"

	"alter/internal/auth"
)

func TestEmailValidation(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ name, input, want string }{
		{"public mailbox", "  Anna+hello@EXAMPLE.invalid  ", "Anna+hello@example.invalid"},
		{"display name", "Anna <anna@example.invalid>", ""},
		{"line break", "anna@example.invalid\r\n", ""},
		{"multiple mailboxes", "a@test.invalid,b@test.invalid", ""},
		{"short domain", "anna@localhost", ""},
		{"domain label", "anna@-mail.example.invalid", ""},
		{"dot before domain", "anna@.example.invalid", ""},
		{"URL", "https://mail.example.invalid", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := mailbox(tc.input)
			if ok != (tc.want != "") || got != tc.want {
				t.Error("wrong mailbox policy")
			}
		})
	}
}

func TestEmailConfigSecrets(t *testing.T) {
	key := auth.Token()
	for k, v := range map[string]string{
		"SMTP_ENABLED": "true", "SMTP_HOST": "smtp.example.invalid", "SMTP_PORT": "465", "SMTP_USER": "synthetic-user", "SMTP_PASSWORD": "synthetic-password", "SMTP_FROM": "demo@example.invalid", "EMAIL_CODE_KEY": key,
	} {
		t.Setenv(k, v)
	}
	c, k, err := SMTPFromEnv()
	if err != nil {
		t.Fatal(err)
	}
	for _, value := range []any{c, EmailDelivery{Sender: c, Key: k}} {
		repr := fmt.Sprintf("%#v %v", value, value)
		if strings.Contains(repr, "synthetic") || strings.Contains(repr, key) {
			t.Error("credentials in formatter")
		}
	}
	for _, tc := range []struct{ name, key, value string }{
		{"untrimmed key", "EMAIL_CODE_KEY", " " + key},
		{"shared key", "SMTP_PASSWORD", key},
		{"hostname with path", "SMTP_HOST", "smtp.example.invalid/path"},
		{"port in hostname", "SMTP_HOST", "smtp.example.invalid:465"},
		{"malformed host", "SMTP_HOST", "smtp..example.invalid"},
		{"plaintext submission", "SMTP_PORT", "25"},
		{"header", "SMTP_FROM", "a@example.invalid\r\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv(tc.key, tc.value)
			if _, _, err := SMTPFromEnv(); !errors.Is(err, errEmailConfig) {
				t.Error("unsafe configuration")
			}
		})
	}
}

// A synthetic SMTP peer speaks to the delivery code over a private net.Pipe.
// It never connects to an SMTP provider, DNS or an external network.
func TestEmailSubmissionTLS(t *testing.T) {
	t.Parallel()
	issuer := httptest.NewTLSServer(http.NotFoundHandler())
	defer issuer.Close()
	certificate := issuer.TLS.Certificates[0]
	roots := x509.NewCertPool()
	roots.AddCert(issuer.Certificate())
	for _, tc := range []struct {
		name, port           string
		noUpgrade, wrongName bool
	}{
		{"implicit TLS", "465", false, false},
		{"STARTTLS", "587", false, false},
		{"missing STARTTLS", "587", true, false},
		{"reject certificate mismatch", "465", false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
			defer cancel()
			left, right := net.Pipe()
			defer left.Close()
			deadline, _ := ctx.Deadline()
			if err := right.SetDeadline(deadline); err != nil {
				t.Fatal(err)
			}
			done := make(chan error, 1)
			go func() {
				defer right.Close()
				done <- smtpPeer(right, certificate, tc.port, tc.noUpgrade)
			}()
			host := "example.com"
			if tc.wrongName {
				host = "other.example.invalid"
			}
			client := smtpSender{host: host, port: tc.port, user: "fixture", password: "secret", from: "sender@example.invalid"}
			err := client.deliver(ctx, left, &tls.Config{ServerName: host, RootCAs: roots, MinVersion: tls.VersionTLS12}, "reader@example.invalid", "00009021")
			left.Close()
			peerErr := <-done
			if tc.wrongName || tc.noUpgrade {
				if !errors.Is(err, errDelivery) {
					t.Fatal("unsafe SMTP accepted")
				}
				if tc.noUpgrade && peerErr != nil {
					t.Fatal(peerErr)
				}
				return
			}
			if peerErr != nil {
				t.Fatal(peerErr)
			}
			if err != nil {
				t.Fatal(err)
			}
		})
	}
}

func smtpPeer(conn net.Conn, cert tls.Certificate, port string, reject bool) error {
	var read *textproto.Reader
	reset := func() { read = textproto.NewReader(bufio.NewReader(conn)) }
	say := func(line string) error { _, err := io.WriteString(conn, line+"\r\n"); return err }
	expect := func(prefix string) error {
		line, err := read.ReadLine()
		if err != nil {
			return err
		}
		if !strings.HasPrefix(line, prefix) {
			return fmt.Errorf("expected %s", strings.Fields(prefix)[0])
		}
		return nil
	}
	hello := func() error {
		reset()
		if err := say("220 smtp.example.invalid"); err != nil {
			return err
		}
		return expect("EHLO ")
	}
	if port == "587" {
		if err := hello(); err != nil {
			return err
		}
		if reject {
			if err := say("250-mail.example.invalid\r\n250 AUTH PLAIN"); err != nil {
				return err
			}
			if line, err := read.ReadLine(); err == nil || line != "" {
				return errors.New("continued after TLS downgrade")
			}
			return nil
		}
		if err := say("250-mail.example.invalid\r\n250 STARTTLS"); err != nil {
			return err
		}
		if err := expect("STARTTLS"); err != nil {
			return err
		}
		if err := say("220 Ready"); err != nil {
			return err
		}
	}
	secure := tls.Server(conn, &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{cert}})
	if err := secure.Handshake(); err != nil {
		return err
	}
	conn = secure
	if port == "465" {
		if err := hello(); err != nil {
			return err
		}
	} else {
		reset()
		if err := expect("EHLO "); err != nil {
			return err
		}
	}
	for _, step := range [][2]string{
		{"250-mail.example.invalid\r\n250 AUTH PLAIN", "AUTH PLAIN " + base64.StdEncoding.EncodeToString([]byte("\x00fixture\x00secret"))},
		{"235 OK", "MAIL FROM:<sender@example.invalid>"},
		{"250 OK", "RCPT TO:<reader@example.invalid>"},
		{"250 OK", "DATA"},
	} {
		if err := say(step[0]); err != nil {
			return err
		}
		if err := expect(step[1]); err != nil {
			return err
		}
	}
	if err := say("354 End with dot"); err != nil {
		return err
	}
	msg, err := mail.ReadMessage(read.DotReader())
	if err != nil {
		return err
	}
	content, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, msg.Body))
	if err != nil {
		return err
	}
	if !strings.Contains(string(content), "00009021") || msg.Header.Get("Message-ID") == "" || msg.Header.Get("Date") == "" {
		return errors.New("invalid MIME content")
	}
	return say("250 OK")
}

func TestEmailDeadline(t *testing.T) {
	t.Parallel()
	left, right := net.Pipe()
	defer left.Close()
	defer right.Close()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	client := smtpSender{host: "smtp.example.invalid", port: "587"}
	if err := client.deliver(ctx, left, &tls.Config{MinVersion: tls.VersionTLS12}, "reader@example.invalid", "00000001"); !errors.Is(err, errDelivery) {
		t.Fatal("cancellation ignored")
	}
}
