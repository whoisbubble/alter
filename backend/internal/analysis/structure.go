package analysis

import (
	"context"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Structure is a suggestion, not a stored profile. The HTTP handler passes
// no identity or session fields to a structurer.
type Structure struct {
	Profile  Profile `json:"profile"`
	Question string  `json:"question"`
}

type Structurer interface {
	Structure(context.Context, string) (Structure, error)
}

var (
	_        Structurer = Fixture{}
	ErrRisk             = errors.New("safety response required")
	ErrAdult            = errors.New("adult confirmation required")
	ErrStory            = errors.New("invalid or sensitive story")
)

var (
	contact       = regexp.MustCompile(`(?i)(@|\+?\d(?:[ ()-]*\d){8,}|(?:паспорт|снилс|номер карты|мой адрес))`)
	ageInStory    = regexp.MustCompile(`(?i)(?:^|[^\pL])(?:мне|мой возраст)\s*[:—-]?\s*(\d{1,3})(?:\s*года?|\s*лет|$|[,;.!?])`)
	weekly        = regexp.MustCompile(`(?i)(?:^|[^\pL\d.,-])(\d{1,5}|один|два|две|три|четыре|пять|полтора)?\s*(полчаса|час(?:а|ов)?|ч\.?|мин(?:ут(?:у|ы)?)?\.?)\s+(?:в|на)\s+недел(?:ю|е)(?:$|[^\pL])`)
	joinCue       = regexp.MustCompile(`(?i)\s+(?:и|а)\s+(хочу |планирую |мечтаю |работаю |могу выделить |есть \d|мешает )`)
	separate      = regexp.MustCompile(`[.!?;…\r\n]+|,\s*|\s+(?:но|зато)\s+`)
	prefix        = regexp.MustCompile(`(?i)^(?:(?:и|но|а|зато|я|теперь|пока|сейчас)\s+)+`)
	goalCue       = regexp.MustCompile(`(?i)^(?:(?:я )?хочу|хотел(?:а)? бы|мне хочется|хочется|планирую|намерен(?:а)?|собираюсь|(?:моя )?цель(?: на год)?|стремлюсь)\s*[:—-]?\s+(.+)`)
	dreamCue      = regexp.MustCompile(`(?i)^(?:мечтаю|(?:моя )?мечта|в будущем|через (?:\d+|пять|десять) лет|к 20\d\d году)\s*[:—-]?\s+(.+)`)
	occupationCue = regexp.MustCompile(`(?i)^(?:я )?(?:работаю|занимаюсь|учусь|ищу работу|в декрете|ухаживаю|веду проект|фриланс|руковожу|преподаю|предприниматель)`)
	pastCue       = regexp.MustCompile(`(?i)^(?:раньше|когда-то|в прошлом|недавно|год назад|\d+ (?:года|лет|месяц(?:а|ев)?) назад|в (?:19|20)\d\d|переехал|сменил|окончил|закончил|уволил|работал|открыл|закрыл|поступил|получил|прош[её]л|прошла|уш[её]л|ушла|вернул|начал)`)
	routineCue    = regexp.MustCompile(`(?i)^(?:обычно|кажд(?:ый|ое|ую)|по (?:утрам|вечерам|будням|выходным|понедельникам|субботам)|в выходные|утром|вечером|после |в будни|привы[кч]|перед |дн[её]м|график|ежедневно)`)
	barrierCue    = regexp.MustCompile(`(?i)^(?:меша[ею]т|сложно|трудно|боюсь|страшно|мало |нет |сомневаюсь|не (?:хватает|уверен|знаю|могу|успеваю|получается)|препятств|устаю|устал|сдерживает)`)
	resourceCue   = regexp.MustCompile(`(?i)^(?:(?:у меня )?есть |могу |умею |помога[ею]т|поддержива[ею]т|владею|доступ(?:ен|на|но)|готов(?:а)? выделить)`)
	infinitive    = regexp.MustCompile(`(?i)^[а-яё-]{2,}(?:ть|ться|ти|тись)(?: |$)`)
	careerGoal    = regexp.MustCompile(`(?i)(професс|карьер|должн|повышен|работ|бизнес|ваканс|резюме|сменить сферу|перейти (?:в|из)|сво[её] дело|собственн.*дело|стартап|аналитик|доход|зарплат|сво[юя] студи|команд|проект)`)
	learningGoal  = regexp.MustCompile(`(?i)(выучить|освоить|учиться|обуч|образован|курс|диплом|программир|экзамен|университет|уч[её]б|изуч)`)
	closeGoal     = regexp.MustCompile(`(?i)(друз|семь|родител|вместе|обща|отношени|близк|дет(?:и|ьми)|реб[её]н|партн[её]р)`)
	restGoal      = regexp.MustCompile(`(?i)(отдых|пауз|на себя|для себя|свободн.*врем|выходн)`)
	motionGoal    = regexp.MustCompile(`(?i)(бег|спорт|танц|ходить|движ|плав|тренир|гуля|марафон)`)
	agencyGoal    = regexp.MustCompile(`(?i)(самостоятел|независим|решать за себя|жить отдельно)`)
	creativeGoal  = regexp.MustCompile(`(?i)(творч|вязать|шить|лепить|снимат|фотограф|писать (?:рассказ|книг|роман|стих)|керамик)`)
)

func suggestPriority(goal string) string {
	switch {
	case careerGoal.MatchString(goal), design.MatchString(goal), ownBusiness.MatchString(goal):
		return "Карьера"
	case watercolor.MatchString(goal), visual.MatchString(goal), music.MatchString(goal), creativeGoal.MatchString(goal):
		return "Творчество"
	case pair.MatchString(goal), closeGoal.MatchString(goal):
		return "Близкие"
	case travel.MatchString(goal), restGoal.MatchString(goal):
		return "Отдых"
	case motionGoal.MatchString(goal):
		return "Движение"
	case language.MatchString(goal), learningGoal.MatchString(goal):
		return "Обучение"
	case agencyGoal.MatchString(goal):
		return "Самостоятельность"
	default:
		return "Другое"
	}
}

func weeklyMinutes(m []string) int {
	if len(m) == 0 {
		return 0
	}
	if strings.EqualFold(m[2], "полчаса") {
		return 30
	}
	n, _ := strconv.Atoi(m[1])
	switch strings.ToLower(m[1]) {
	case "один":
		n = 1
	case "две", "два":
		n = 2
	case "три":
		n = 3
	case "четыре":
		n = 4
	case "пять":
		n = 5
	case "полтора":
		if strings.HasPrefix(strings.ToLower(m[2]), "ч") {
			return 90
		}
	case "":
		if strings.EqualFold(m[2], "час") {
			return 60
		}
	}
	if strings.HasPrefix(strings.ToLower(m[2]), "ч") {
		n *= 60
	}
	if n > 10080 {
		return 0
	}
	return n
}

func storyInput(raw string) (Profile, []string, error) {
	if !utf8.ValidString(raw) || utf8.RuneCountInString(raw) > 900 || utf8.RuneCountInString(strings.TrimSpace(raw)) < 3 || strings.ContainsRune(raw, 0) {
		return Profile{}, nil, ErrStory
	}
	text := compact(raw)
	if danger.MatchString(text) {
		return Profile{}, nil, ErrRisk
	}
	if !safeText(text, 900) || contact.MatchString(text) {
		return Profile{}, nil, ErrStory
	}
	p := Profile{Priorities: []string{}}
	for _, m := range ageInStory.FindAllStringSubmatch(text, -1) {
		age, _ := strconv.Atoi(m[1])
		if age < 18 {
			return Profile{}, nil, ErrAdult
		}
		if age > 120 || p.Age != 0 && p.Age != age {
			return Profile{}, nil, ErrStory
		}
		p.Age = age
	}
	if times := weekly.FindAllStringSubmatch(text, -1); len(times) == 1 {
		p.Minutes = weeklyMinutes(times[0])
	}
	// Keep age and the weekly budget local. The optional model sees only the
	// remaining fragments. Original text never enters a DB, log or URL here.
	var fragments []string
	separated := joinCue.ReplaceAllString(raw, ";$1")
	for _, part := range separate.Split(separated, -1) {
		part = compact(part)
		if part == "" || ageInStory.MatchString(part) || weekly.MatchString(part) || strings.Contains(strings.ToLower(part), "меня зовут") {
			continue
		}
		fragments = append(fragments, part)
	}
	return p, fragments, nil
}

func firstUpper(s string) string {
	r, n := utf8.DecodeRuneInString(s)
	if n == 0 {
		return ""
	}
	return string(unicode.ToUpper(r)) + s[n:]
}

func complete(p Profile) (Structure, error) {
	if !p.Valid(false) || p.Risk() {
		return Structure{}, ErrStory
	}
	switch {
	case p.Goal == "":
		return Structure{p, "Что вы хотите изменить в своей жизни за ближайший год?"}, nil
	case utf8.RuneCountInString(p.Goal) < 3:
		return Structure{}, ErrStory
	}
	p.Priorities = []string{suggestPriority(p.Goal)}
	if !p.Valid(true) {
		return Structure{}, ErrStory
	}
	if p.Minutes == 0 {
		return Structure{p, "Сколько времени в неделю вы готовы уделять этой цели?"}, nil
	}
	return Structure{Profile: p}, nil
}

func assign(dst *string, phrase string, limit int) {
	if *dst == "" && safeText(phrase, limit) {
		*dst = firstUpper(phrase)
	}
}

func (Fixture) Structure(ctx context.Context, raw string) (Structure, error) {
	if err := ctx.Err(); err != nil {
		return Structure{}, err
	}
	p, phrases, err := storyInput(raw)
	if err != nil {
		return Structure{}, err
	}
	for _, phrase := range phrases {
		line := prefix.ReplaceAllString(phrase, "")
		if m := goalCue.FindStringSubmatch(line); m != nil {
			assign(&p.Goal, m[1], 140)
			continue
		}
		if m := dreamCue.FindStringSubmatch(line); m != nil {
			dream := m[1]
			if rest := dreamCue.FindStringSubmatch(dream); rest != nil {
				dream = rest[1]
			}
			if rest := goalCue.FindStringSubmatch(dream); rest != nil {
				dream = rest[1]
			}
			assign(&p.Dream, dream, 160)
			continue
		}
		switch {
		case barrierCue.MatchString(line):
			assign(&p.Barrier, line, 160)
		case pastCue.MatchString(line):
			assign(&p.Past, line, 160)
		case occupationCue.MatchString(line):
			assign(&p.Occupation, line, 60)
		case routineCue.MatchString(line):
			assign(&p.Routine, line, 150)
		case resourceCue.MatchString(line):
			assign(&p.Resource, line, 160)
		case infinitive.MatchString(line):
			assign(&p.Goal, line, 140)
		}
	}
	return complete(p)
}
