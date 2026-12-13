package bot

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

var telegramToken = regexp.MustCompile(`^[0-9]+:[A-Za-z0-9_-]+$`)
var errRequest = errors.New("invalid delivery settings")

// Request serializes a worker's approved reply without sending it. Keep the
// platform-specific tokens separate. Never log the Telegram URL or MAX headers.
func (reply Reply) Request(ctx context.Context, telegramSecret, maxSecret string) (*http.Request, error) {
	if reply.UserID <= 0 || len(reply.Body) == 0 {
		return nil, errRequest
	}
	var endpoint string
	switch reply.Platform {
	case "telegram":
		if !telegramToken.MatchString(telegramSecret) {
			return nil, errRequest
		}
		endpoint = "https://api.telegram.org/bot" + telegramSecret + "/sendMessage"
	case "max":
		if maxSecret == "" || strings.ContainsAny(maxSecret, "\r\n\t ") {
			return nil, errRequest
		}
		endpoint = "https://platform-api2.max.ru/messages?user_id=" + strconv.FormatInt(reply.UserID, 10)
	default:
		return nil, errRequest
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(reply.Body))
	if err != nil {
		return nil, errRequest
	}
	if reply.Platform == "max" {
		req.Header.Set("Authorization", maxSecret)
	}
	req.Header.Set("Content-Type", "application/json")
	return req, nil
}
