package config

import (
	"testing"
	"time"
)

func TestReportOffer(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("DATABASE_URL", "local")
	t.Setenv("FULL_PRICE_RUB_MINOR", "")
	t.Setenv("NEW_YEAR_PRICE_RUB_MINOR", "")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, at        string
		amount, regular int64
		active          bool
	}{
		{"prior tariff", "2026-12-12T13:59:59.999999999Z", 15000, 15000, false},
		{"announcement", "2026-12-12T14:00:00Z", 15000, 20000, true},
		{"last instant", "2027-01-10T23:59:59.999999999+10:00", 15000, 20000, true},
		{"new tariff", "2027-01-10T14:00:00Z", 20000, 20000, false},
		{"does not recur", "2027-12-31T12:00:00Z", 20000, 20000, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			at, err := time.Parse(time.RFC3339Nano, tc.at)
			if err != nil {
				t.Fatal(err)
			}
			o := cfg.ReportOffer(at)
			if o.Regular != tc.regular || o.Amount != tc.amount || (o.EndsAt != nil) != tc.active {
				t.Fatalf("offer at %s: got %+v, want %+v", tc.at, o, tc)
			}
			if o.EndsAt != nil && o.EndsAt.Format(time.RFC3339) != "2027-01-11T00:00:00+10:00" {
				t.Fatal(o.EndsAt)
			}
		})
	}
}

func TestReportPricingConfiguration(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("DATABASE_URL", "local")
	at := time.Date(2027, time.January, 5, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name, regular, seasonal string
		want                    int64
		active                  bool
	}{
		{"explicit default", "20000", "", 15000, true},
		{"disabled", "20000", "0", 20000, false},
		{"existing custom price", "15000", "", 15000, false},
		{"custom campaign", "18000", "12000", 12000, true},
		{"negative", "20000", "-1", 0, false},
		{"equal", "20000", "20000", 0, false},
		{"above tariff", "20000", "21000", 0, false},
		{"not kopecks", "20000", "150.00", 0, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("FULL_PRICE_RUB_MINOR", tc.regular)
			t.Setenv("NEW_YEAR_PRICE_RUB_MINOR", tc.seasonal)
			cfg, err := Load()
			if tc.want == 0 {
				if err == nil {
					t.Fatalf("accepted invalid price %q", tc.seasonal)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			o := cfg.ReportOffer(at)
			if o.Amount != tc.want || (o.EndsAt != nil) != tc.active {
				t.Fatalf("got %+v, want %+v", o, tc)
			}
		})
	}
}
