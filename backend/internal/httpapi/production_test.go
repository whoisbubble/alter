package httpapi

import (
	"alter/internal/config"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCommercialSurface(t *testing.T) {
	c := config.Config{Production: true, Origin: config.SiteOrigin, Payment: config.PaymentConfig{Enabled: true}, External: true}
	router := New(c, nil)
	for _, tc := range []struct {
		path string
		web  bool
		want int
	}{
		{"/api/v1/auth/dev", true, 404},
		{"/api/v1/orders/any/demo-confirm", true, 404},
		{"/api/v1/orders", false, 403},
		{"/api/v1/orders", true, 401},
		{"/webhooks/platega", false, 403},
		{"/webhooks/platega/", false, 403},
		{"/api/v1/auth/email/start", false, 403},
	} {
		r := httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader("{}"))
		r.AddCookie(&http.Cookie{Name: "alter_session", Value: "legacy"})
		if tc.web {
			r.Header.Set("X-Alter", "1")
			r.Header.Set("Origin", c.Origin)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%s got %d want %d", tc.path, w.Code, tc.want)
		}
	}
	w := httptest.NewRecorder()
	s := server{cfg: c}
	s.cookie(w, "opaque", 3600)
	ck := w.Result().Cookies()[0]
	if ck.Name != "__Host-alter_session" || !ck.HttpOnly || !ck.Secure || ck.Path != "/" || ck.Domain != "" || ck.SameSite != http.SameSiteLaxMode {
		t.Fatal("unsafe public cookie")
	}
}
