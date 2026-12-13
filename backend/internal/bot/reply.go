package bot

import (
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
)

var botName = regexp.MustCompile(`^[a-zA-Z0-9_]+$`)

type Settings struct {
	AppURL, MaxName, Support string
}

// Reply is a proposed outbox action. Apply StopReminders transactionally to the
// sender's preferences before enqueueing the acknowledgement. No live delivery.
type Reply struct {
	StopReminders bool
	UserID        int64
	Platform      string
	Body          json.RawMessage
}

func (s Settings) BuildReply(e Event) (Reply, error) {
	if e.Kind != "command" || e.UserID <= 0 {
		return Reply{}, ErrInvalid
	}
	out := Reply{Platform: e.Platform, UserID: e.UserID}
	var text string
	switch e.Command {
	case "/start":
		text = "ALTER помогает исследовать возможный путь к вашей цели."
	case "/help":
		text = "Откройте приложение, заполните анкету и выберите первый шаг. /paysupport — помощь с оплатой. /notifications — напоминания."
	case "/notifications":
		text = "Напоминания по умолчанию выключены. Чтобы отказаться от них, отправьте /stop."
	case "/stop":
		out.StopReminders = true
		text = "Напоминания отключены."
	case "/paysupport":
		if strings.TrimSpace(s.Support) == "" {
			return Reply{}, ErrInvalid
		}
		text = "Поддержка по оплате — " + s.Support + ". Укажите номер заказа. Не присылайте данные карты или текст анкеты."
	default:
		return Reply{}, ErrInvalid
	}
	body := map[string]any{"text": text}
	switch e.Platform {
	case "telegram":
		u, err := url.Parse(s.AppURL)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
			return Reply{}, ErrInvalid
		}
		body["chat_id"] = e.UserID
		button := map[string]any{"text": "Открыть ALTER", "web_app": map[string]string{"url": s.AppURL}}
		body["reply_markup"] = map[string]any{"inline_keyboard": [][]any{{button}}}
	case "max":
		if !botName.MatchString(s.MaxName) {
			return Reply{}, ErrInvalid
		}
		button := map[string]string{"type": "open_app", "text": "Открыть ALTER", "web_app": s.MaxName}
		body["attachments"] = []any{map[string]any{"type": "inline_keyboard", "payload": map[string]any{"buttons": [][]any{{button}}}}}
	default:
		return Reply{}, ErrInvalid
	}
	data, err := json.Marshal(body)
	if err != nil {
		return Reply{}, err
	}
	out.Body = data
	return out, nil
}
