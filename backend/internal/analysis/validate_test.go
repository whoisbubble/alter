package analysis

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestDecode(t *testing.T) {
	p := synthetic()
	out, err := (Fixture{}).Generate(t.Context(), p, p.Plan(), nil)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(out)
	if err != nil {
		t.Fatal(err)
	}
	change := func(old, new string) string { return strings.Replace(string(raw), old, new, 1) }
	for name, input := range map[string]string{
		"empty": "", "invalid": "{}{}", "null": "null", "space": "  ",
		"injected":        change(`"step":`, `"paid":true,"step":`),
		"bad source":      change(`"sourceIds":[]`, `"sourceIds":["missing"]`),
		"bad fact":        change(`"goal"`, `"income"`),
		"link":            change(out.Step, "https://invalid.example"),
		"stereotype":      change(out.Step, "Все женщины хотят этого"),
		"promise":         change(out.Step, "Вам гарантирован успех"),
		"percentage":      change(out.Step, "Шансы 75%"),
		"diagnosis":       change(out.Step, "Ваш диагноз выгорание"),
		"null horizon":    change(`"months":0`, `"months":null`),
		"missing horizon": change(`"months":0,`, ""),
		"duplicate":       change(`"months":0`, `"months":12,"months":0`),
		"case mismatch":   change(`"months":0`, `"Months":0`),
		"missing ids":     change(`,"sourceIds":[]`, ""),
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			if _, err := Decode([]byte(input), nil); !errors.Is(err, ErrOutput) {
				t.Fatal("unsafe output accepted")
			}
		})
	}
}
