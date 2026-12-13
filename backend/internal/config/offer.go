package config

import "time"

// ReportOffer quotes a new, one-time order. All amounts are kopecks.
// Regular is the scheduled post-campaign tariff, not a prior sale price.
type ReportOffer struct {
	Amount  int64      `json:"amount"`
	Regular int64      `json:"regular"`
	EndsAt  *time.Time `json:"endsAt,omitempty"`
}

func (c Config) ReportOffer(now time.Time) ReportOffer {
	offer := ReportOffer{Amount: c.ReportMinor, Regular: c.ReportMinor}
	if c.NewYearMinor <= 0 || c.NewYearMinor >= c.ReportMinor {
		return offer
	}
	// A single campaign, not an annually recurring or per-visitor countdown.
	zone := time.FixedZone("VLAT", 10*60*60)
	start := time.Date(2026, time.December, 13, 0, 0, 0, 0, zone)
	end := time.Date(2027, time.January, 11, 0, 0, 0, 0, zone)
	switch {
	case now.Before(start):
		// The original 150 ₽ tariff predates the announcement of the increase.
		if c.ReportMinor == 20000 && c.NewYearMinor == 15000 {
			offer.Amount, offer.Regular = 15000, 15000
		}
	case now.Before(end):
		offer.Amount = c.NewYearMinor
		offer.EndsAt = &end
	}
	return offer
}
