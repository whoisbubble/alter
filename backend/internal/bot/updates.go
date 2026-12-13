// Package bot authenticates inbound webhooks. It never sends messages or
// updates accounts itself. Persist the returned event before acknowledging it.
package bot

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"regexp"
	"strings"
)

var ErrInvalid = errors.New("invalid or unsupported bot update")
var secretPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,256}$`)

func read(r *http.Request, header, secret string, dest any) error {
	typ, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || typ != "application/json" || r.Method != "POST" || r.Body == nil || !secretPattern.MatchString(secret) ||
		len(r.Header.Values(header)) != 1 || subtle.ConstantTimeCompare([]byte(secret), []byte(r.Header.Get(header))) != 1 {
		return ErrInvalid
	}
	const maxSize = 64 << 10
	data, err := io.ReadAll(io.LimitReader(r.Body, maxSize+1))
	if err != nil || len(data) > maxSize || json.Unmarshal(data, dest) != nil {
		return ErrInvalid
	}
	return nil
}

type Payment struct {
	Currency  string `json:"currency"`
	Amount    int64  `json:"total_amount"`
	Payload   string `json:"invoice_payload"`
	ChargeID  string `json:"telegram_payment_charge_id"`
	Recurring bool   `json:"is_recurring"`
}
type Event struct {
	Platform  string
	UpdateID  int64  // Telegram update_id or MAX timestamp in milliseconds
	MessageID string // MAX mid, use with user and event type in dedupe key
	UserID    int64
	Kind      string // command, pre_checkout_query, successful_payment or refunded_payment
	Command   string
	QueryID   string
	Payment   Payment
}
type tgUser struct {
	ID  int64 `json:"id"`
	Bot bool  `json:"is_bot"`
}
type tgUpdate struct {
	ID    int64 `json:"update_id"`
	Query *struct {
		ID   string `json:"id"`
		From tgUser `json:"from"`
		Payment
	} `json:"pre_checkout_query"`
	Message *struct {
		From tgUser `json:"from"`
		Chat struct {
			ID   int64
			Type string
		} `json:"chat"`
		Text       string   `json:"text"`
		Successful *Payment `json:"successful_payment"`
		Refunded   *Payment `json:"refunded_payment"`
	} `json:"message"`
}

func DecodeTelegram(r *http.Request, secret string) (Event, error) {
	var update tgUpdate
	if err := read(r, "X-Telegram-Bot-Api-Secret-Token", secret, &update); err != nil {
		return Event{}, err
	}
	if update.ID <= 0 || (update.Query == nil) == (update.Message == nil) {
		return Event{}, ErrInvalid
	}
	event := Event{Platform: "telegram", UpdateID: update.ID}
	if q := update.Query; q != nil {
		if q.From.Bot || q.From.ID <= 0 || q.ID == "" {
			return Event{}, ErrInvalid
		}
		event.Kind, event.UserID, event.QueryID, event.Payment = "pre_checkout_query", q.From.ID, q.ID, q.Payment
		return event, nil
	}
	m := update.Message
	if m.Chat.Type != "private" || m.Chat.ID <= 0 || m.From.ID != m.Chat.ID || m.From.Bot || m.Successful != nil && m.Refunded != nil {
		return Event{}, ErrInvalid
	}
	event.UserID = m.From.ID
	switch {
	case m.Successful != nil:
		event.Kind, event.Payment = "successful_payment", *m.Successful
	case m.Refunded != nil:
		event.Kind, event.Payment = "refunded_payment", *m.Refunded
	default:
		return command(event, m.Text)
	}
	return event, nil
}

type maxUser struct {
	ID  int64 `json:"user_id"`
	Bot bool  `json:"is_bot"`
}
type maxUpdate struct {
	Kind      string  `json:"update_type"`
	Timestamp int64   `json:"timestamp"`
	User      maxUser `json:"user"`
	Message   struct {
		Sender    maxUser `json:"sender"`
		Recipient struct {
			Type string `json:"chat_type"`
		} `json:"recipient"`
		Body struct{ Text, MID string } `json:"body"`
	} `json:"message"`
}

func DecodeMax(r *http.Request, secret string) (Event, error) {
	var u maxUpdate
	if len(secret) < 5 || read(r, "X-Max-Bot-Api-Secret", secret, &u) != nil || u.Timestamp <= 0 {
		return Event{}, ErrInvalid
	}
	event := Event{Platform: "max", UpdateID: u.Timestamp}
	who, cmd := u.User, "/start"
	switch u.Kind {
	case "bot_started":
	case "message_created":
		if u.Message.Recipient.Type != "dialog" || u.Message.Body.MID == "" {
			return Event{}, ErrInvalid
		}
		who, cmd, event.MessageID = u.Message.Sender, u.Message.Body.Text, u.Message.Body.MID
	default:
		return Event{}, ErrInvalid
	}
	if who.Bot || who.ID <= 0 {
		return Event{}, ErrInvalid
	}
	event.UserID = who.ID
	return command(event, cmd)
}
func command(event Event, body string) (Event, error) {
	fields := strings.Fields(body)
	if len(fields) == 0 {
		return Event{}, ErrInvalid
	}
	switch fields[0] {
	case "/start", "/help", "/paysupport", "/notifications", "/stop":
		event.Kind, event.Command = "command", fields[0]
		return event, nil
	}
	return Event{}, ErrInvalid
}
