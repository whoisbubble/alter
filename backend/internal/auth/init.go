package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

var ErrInvalid = errors.New("invalid launch data")

func Token() string {
	b := make([]byte, 32)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}
func Digest(token string) []byte { b := sha256.Sum256([]byte(token)); return b[:] }
func mac(key []byte, value string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(value))
	return h.Sum(nil)
}

func Telegram(raw, token string, now time.Time) (string, error) {
	values, err := url.ParseQuery(raw)
	if err != nil {
		return "", ErrInvalid
	}
	// Bot-token HMAC covers signature too. Only the Ed25519 flow omits that field.
	return verify(values, token, now)
}
func Max(raw, token string, now time.Time) (string, error) {
	// Accept either Bridge.initData or the WebAppData fragment, never a URL.
	fields, err := url.ParseQuery(strings.TrimPrefix(raw, "#"))
	if err != nil {
		return "", ErrInvalid
	}
	if fields.Has("WebAppData") {
		for _, v := range fields {
			if len(v) != 1 {
				return "", ErrInvalid
			}
		}
		fields, err = url.ParseQuery(fields.Get("WebAppData"))
		if err != nil {
			return "", ErrInvalid
		}
	}
	return verify(fields, token, now)
}
func verify(v url.Values, token string, now time.Time) (string, error) {
	if token == "" || len(v["hash"]) != 1 {
		return "", ErrInvalid
	}
	sig, err := hex.DecodeString(v.Get("hash"))
	if err != nil {
		return "", ErrInvalid
	}
	v.Del("hash")
	keys := make([]string, 0, len(v))
	for k, values := range v {
		if k == "" || len(values) != 1 || strings.ContainsAny(k, "=\n\r") || strings.ContainsAny(values[0], "\n\r") {
			return "", ErrInvalid
		}
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for i, k := range keys {
		keys[i] = k + "=" + v.Get(k)
	}
	if !hmac.Equal(sig, mac(mac([]byte("WebAppData"), token), strings.Join(keys, "\n"))) {
		return "", ErrInvalid
	}
	ts, err := strconv.ParseInt(v.Get("auth_date"), 10, 64)
	if err != nil || ts > now.Unix() || ts < now.Unix()-300 {
		return "", ErrInvalid
	}
	var user struct {
		ID int64 `json:"id"`
	}
	if json.Unmarshal([]byte(v.Get("user")), &user) != nil || user.ID <= 0 {
		return "", ErrInvalid
	}
	return strconv.FormatInt(user.ID, 10), nil
}
