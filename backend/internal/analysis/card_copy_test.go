package analysis

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPortraitCards(t *testing.T) {
	t.Parallel()
	cases := []struct{ name, priority, goal string }{
		{"analytics", "Карьера", "Перейти в аналитику"},
		{"design", "Карьера", "Стать продуктовым дизайнером"},
		{"business", "Карьера", "Открыть свою студию"},
		{"work", "Карьера", "Сменить профессию"},
		{"return", "Карьера", "Вернуться к работе"},
		{"promotion", "Карьера", "Получить повышение"},
		{"watercolor", "Творчество", "Рисовать акварелью"},
		{"drawing", "Творчество", "Рисовать"},
		{"music", "Творчество", "Написать песню"},
		{"writing", "Творчество", "Писать рассказы"},
		{"create", "Творчество", "Открыть мастерскую"},
		{"rest", "Отдых", "Находить время для себя"},
		{"travel", "Отдых", "Поехать в горы"},
		{"family", "Близкие", "Навещать друзей"},
		{"couple", "Близкие", "Чаще быть вдвоём"},
		{"language", "Обучение", "Выучить английский"},
		{"learning", "Обучение", "Освоить навык"},
		{"motion", "Движение", "Танцевать"},
		{"agency", "Самостоятельность", "Решать за себя"},
		{"goal", "Другое", "Личная цель"},
	}
	if len(cases) != len(cardText) {
		t.Fatal("missing card fixtures")
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			p := Profile{Priorities: []string{tc.priority}, Goal: tc.goal + " PRIVATE", Past: "PRIVATE", Name: "PRIVATE", Occupation: "PRIVATE", Routine: "PRIVATE", Resource: "PRIVATE", Barrier: "PRIVATE", Dream: "PRIVATE"}
			plan := p.Plan()
			if got := p.subject(plan.Topic); got != tc.name {
				t.Fatalf("got subject %q", got)
			}
			portrait := p.Portrait(plan)
			if portrait == nil || len(portrait.Cards) != 4 {
				t.Fatal("expected four cards")
			}
			titles, lines := map[string]bool{}, map[string]bool{}
			for _, key := range []string{"chapter", "letter", "vector", "timeline"} {
				card := portrait.Cards[key]
				if !safeText(card.Title, 36) || !safeText(card.Line, 120) || titles[card.Title] || lines[card.Line] {
					t.Fatalf("invalid or duplicate copy for %s: %+v", key, card)
				}
				titles[card.Title], lines[card.Line] = true, true
			}
			if card := portrait.Cards["vector"]; card.Title != portrait.Title || card.Line != portrait.Line {
				t.Fatal("lost original vector")
			}
			b, err := json.Marshal(portrait)
			if err != nil || !strings.Contains(string(b), `"cards":{`) || strings.Contains(string(b), "PRIVATE") {
				t.Fatal("invalid public copy")
			}
		})
	}
}
