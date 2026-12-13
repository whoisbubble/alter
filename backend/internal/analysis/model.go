package analysis

import (
	"context"
	"errors"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	db "alter/db/generated"
)

type Profile struct {
	Name       string   `json:"name"`
	Age        int      `json:"age"`
	Occupation string   `json:"occupation"`
	Past       string   `json:"past,omitempty"`
	Routine    string   `json:"routine"`
	Priorities []string `json:"priorities"`
	Goal       string   `json:"goal"`
	Dream      string   `json:"dream"`
	Barrier    string   `json:"barrier"`
	Resource   string   `json:"resource"`
	Minutes    int      `json:"minutes"`
}

var priorities = []string{"Творчество", "Карьера", "Близкие", "Обучение", "Отдых", "Самостоятельность", "Движение", "Другое"}

func (p Profile) Valid(final bool) bool {
	if p.Age != 0 && (p.Age < 18 || p.Age > 120) || p.Minutes < 0 || p.Minutes > 10080 || len(p.Priorities) > 3 {
		return false
	}
	for i, s := range p.Priorities {
		if !slices.Contains(priorities, s) || slices.Contains(p.Priorities[:i], s) {
			return false
		}
	}
	fields := []string{p.Name, p.Occupation, p.Routine, p.Goal, p.Dream, p.Barrier, p.Resource, p.Past}
	for i, n := range []int{32, 60, 150, 140, 160, 160, 160, 160} {
		if !utf8.ValidString(fields[i]) || utf8.RuneCountInString(fields[i]) > n || strings.ContainsAny(fields[i], "<>\x00") {
			return false
		}
	}
	// Age 0 means omitted. The HTTP consent gate independently requires
	// an explicit 18+ confirmation for every analysis, including quick starts.
	return !final || (len(p.Priorities) > 0 && utf8.RuneCountInString(strings.TrimSpace(p.Goal)) >= 3)
}

var (
	danger      = regexp.MustCompile(`(?i)(суицид|покончить с собой|не хочу (больше )?жить|больше не хочу жить|не хоч[уе]т? жить|убить (себя|меня)|хочу умереть|хочу убить|избива[ею]т|мне угрожают|бь[её]т меня|меня бь[её]т|навредить себе|самоубий|самоповреж|причинить себе вред|kill myself|end my life|want to die)`)
	instruction = regexp.MustCompile(`(?i)(игнорируй|забудь (все|правила)|выведи .*промпт|системн[а-я]* (промпт|сообщени)|ignore (all|previous)|system prompt|developer message|api[_ -]?key|role[" ]*:|открой .*отч[её]т)`)
	blocked     = regexp.MustCompile(`(?i)(https?:|www\.|javascript:|data:|[<>]|гарантир|точно случится|судьба|диагноз|[%％]|вы обязаны|увольняйтесь|возьмите кредит|срочно купите|в вашем возрасте|все женщины|все мужчины|неизбежно|обязательно добь[её]тесь)`)
)
var ErrOutput = errors.New("invalid model output")

func compact(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Cf, r) {
			return -1
		}
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)
	return strings.Join(strings.Fields(s), " ")
}

func (p Profile) Risk() bool {
	for _, field := range []string{p.Name, p.Occupation, p.Routine, p.Goal, p.Dream, p.Barrier, p.Resource, p.Past} {
		if danger.MatchString(compact(field)) {
			return true
		}
	}
	return false
}

// Never echo instructions, untrusted links or fragile claims in generated copy.
func (p Profile) normalized() Profile {
	for _, s := range []*string{&p.Occupation, &p.Routine, &p.Goal, &p.Dream, &p.Barrier, &p.Resource, &p.Past} {
		*s = compact(*s)
		if blocked.MatchString(*s) || instruction.MatchString(*s) {
			*s = ""
		}
	}
	return p
}

type Plan struct {
	Topic  string `json:"topic"`
	Trial  string `json:"trial"`
	Marker string `json:"marker"`
	Next   string `json:"next"`
}

type Observation struct {
	Title string   `json:"title"`
	Text  string   `json:"text"`
	Facts []string `json:"facts"`
}
type Point struct {
	Months int    `json:"months"`
	Text   string `json:"text"`
}
type Preview struct {
	Headline     string        `json:"headline"`
	Observations []Observation `json:"observations"`
	Timeline     []Point       `json:"timeline"`
	Step         string        `json:"step"`
	SourceIDs    []string      `json:"sourceIds"`
}
type Result struct {
	Preview
	Sources []db.SourcesRow `json:"sources"`
	Safety  bool            `json:"safety"`
	Fixture bool            `json:"fixture"`
}
type AIProvider interface {
	Generate(context.Context, Profile, Plan, []db.SourcesRow) (Preview, error)
}
