package provider

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type redirect struct{ t *testing.T }

func (r redirect) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.URL.Host != "api.telegram.org" {
		r.t.Fatal("followed third party redirect")
	}
	return &http.Response{StatusCode: 307, Header: http.Header{"Location": []string{"https://example.invalid/"}}, Body: io.NopCloser(strings.NewReader(""))}, nil
}
func TestRedirect(t *testing.T) {
	t.Parallel()
	s := Stars{Transport: redirect{t}, Token: "123:dummy"}
	_, err := s.Create(t.Context(), xtr())
	if !errors.Is(err, ErrUnknown) || strings.Contains(err.Error(), s.Token) {
		t.Fatal("unexpected response or token exposure")
	}
}
func TestExactAmounts(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, wire string
		want       int64
		ok         bool
	}{
		{"kopeck", "0.01", 1, true}, {"whole", "150", 15000, true}, {"tenths", "15.5", 1550, true}, {"decimal", "10.20", 1020, true}, {"exponent", "1e2", 10000, false}, {"negative", "-1", -100, false}, {"overflow", "92233720368547759", 1, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if matches([]byte(tc.wire), tc.want) != tc.ok {
				t.Fatal(tc.wire)
			}
		})
	}
}
