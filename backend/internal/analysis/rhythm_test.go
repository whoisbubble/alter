package analysis

import (
	"strings"
	"testing"
)

func TestProfile_PortraitSchedule(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name                   string
		minutes                int
		barrier, insight, step string
	}{
		{"unknown", 0, "", "сколько времени", "На этой неделе"},
		{"tiny", 1, "", "У вас 1 мин.", "до 1 мин."},
		{"one", 15, "", "до 15 мин.", "до 15 мин."},
		{"interrupted", 60, "Время постоянно прерывают", "три подхода по 20 мин.", "до 20 мин."},
		{"spare", 120, "", "60 мин. в запасе", "до 20 мин."},
		{"low energy", 30, "К вечеру нет сил", "три подхода по 10 мин.", "до 10 мин."},
		{"hesitation", 20, "Боюсь, что не получится", "два подхода по 10 мин.", "до 10 мин."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			p := synthetic()
			p.Minutes, p.Barrier = tc.minutes, tc.barrier
			plan := p.Plan()
			got := p.Portrait(plan)
			preview, err := (Fixture{}).Generate(t.Context(), p, plan, nil)
			if err != nil || got == nil || !strings.Contains(got.Insight, tc.insight) || !strings.Contains(preview.Step, tc.step) {
				t.Fatalf("inconsistent time budget: %v / %s / %v", got, preview.Step, err)
			}
		})
	}
}
