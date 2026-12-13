package analysis

import (
	"errors"
	"strings"
	"testing"
)

func TestProfile_Expand(t *testing.T) {
	t.Parallel()
	p := synthetic()
	plan := p.Plan()
	src := evidenceFixture()
	preview, err := (Fixture{}).Generate(t.Context(), p, plan, src)
	if err != nil {
		t.Fatal(err)
	}
	snapshot := Result{Preview: preview, Fixture: true, Sources: src}
	report, err := p.Expand(plan, snapshot)
	if err != nil {
		t.Fatal(err)
	}
	if report.Steps[0] != preview.Step || report.Paths[1].Year != preview.Timeline[1].Text || report.Paths[1].Later != preview.Timeline[2].Text {
		t.Fatal("paid path diverged from saved preview")
	}
	if !strings.Contains(report.Paths[1].Condition, "30 мин. в запасе") {
		t.Fatal("spare time lost")
	}
	for _, tc := range []struct {
		name   string
		change func(*Result)
	}{
		{"safety", func(r *Result) { r.Safety = true }},
		{"missing timeline", func(r *Result) { r.Timeline = nil }},
		{"missing evidence", func(r *Result) { r.Sources = nil }},
		{"clarification", func(r *Result) { r.Headline = "Уточните цель" }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			copy := snapshot
			tc.change(&copy)
			if _, err := p.Expand(plan, copy); !errors.Is(err, ErrOutput) {
				t.Fatalf("unusable snapshot accepted %v", err)
			}
		})
	}
}

func TestProfile_ExpandDifferentOutcomes(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, priority, goal, free, project string
	}{
		{"design", "Карьера", "Стать продуктовым дизайнером", "экранов", "прототипа"},
		{"analytics", "Карьера", "Перейти в аналитику", "расчётам", "графика"},
		{"business", "Карьера", "Открыть свою студию", "разговоров", "услуги"},
		{"rest", "Отдых", "Находить время для себя", "чай", "список"},
		{"return", "Карьера", "Вернуться к работе", "задач", "резюме"},
		{"couple", "Близкие", "Чаще быть вдвоём", "вопрос", "свиданий"},
		{"watercolor", "Творчество", "Рисовать акварелью", "цвета", "календарь"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			p := Profile{Priorities: []string{tc.priority}, Goal: tc.goal}
			plan := p.Plan()
			preview, err := (Fixture{}).Generate(t.Context(), p, plan, nil)
			if err != nil {
				t.Fatal(err)
			}
			got, err := p.Expand(plan, Result{Preview: preview, Fixture: true})
			if err != nil {
				t.Fatal(err)
			}
			a, b, c := got.Paths[0], got.Paths[1], got.Paths[2]
			if !strings.Contains(a.Year, tc.free) || !strings.Contains(c.Year, tc.project) ||
				a.Year == b.Year || b.Year == c.Year || a.Later == c.Later || b.Later == c.Later {
				t.Fatalf("repeated or generic alternatives: %+v", got.Paths)
			}
		})
	}
}
