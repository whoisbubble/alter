package analysis

import (
	"fmt"
	"regexp"
)

var (
	bedtime       = regexp.MustCompile(`(?i)(усн[её]т|уснут|после укладывания|после отбоя|укладыва[[:alpha:]а-яё]* (дет|реб[её]н|малыш)|(?:дети|реб[её]нок|малыш) засыпа)`)
	interruptions = regexp.MustCompile(`(?i)(прерыв|прерв|отвлек|отрыва|рывками|постоянно зовут|непредсказу|без перерыв|планы меняются)`)
	tired         = regexp.MustCompile(`(?i)(устал|устаю|нет сил|мало сил|сил не|нет энергии)`)
	hesitant      = regexp.MustCompile(`(?i)(боюсь|страшно|нерешитель|идеально|не получится|не уверен)`)
)

type weeklyRhythm struct {
	minutes, session                               int
	afterBedtime, interrupted, lowEnergy, hesitant bool
}

func (p Profile) rhythm() weeklyRhythm {
	r := weeklyRhythm{
		minutes: p.Minutes, afterBedtime: bedtime.MatchString(p.Routine),
		interrupted: interruptions.MatchString(p.Barrier), lowEnergy: tired.MatchString(p.Barrier),
		hesitant: hesitant.MatchString(p.Barrier),
	}
	// A maximum for the first attempt, not a normative dose. Never round up
	// to a longer session than the budget provided by this user.
	r.session = min(20, r.minutes)
	if r.lowEnergy || r.hesitant {
		r.session = min(r.session, 10)
	}
	return r
}

func (r weeklyRhythm) recovery() string {
	switch {
	case r.lowEnergy:
		return "Вспомните, когда у вас обычно больше сил. Если день выдался тяжёлым, отложите занятие."
	case r.interrupted:
		return "Если придётся прерваться, оставьте себе короткую записку о том, с чего продолжить."
	case r.hesitant:
		return "Первую работу можно оставить у себя. За что вы бы взялись, если бы никто не видел результат?"
	default:
		return "Подумайте, какую часть можно пропустить и всё равно начать."
	}
}

func (r weeklyRhythm) pace() string {
	switch {
	case r.minutes == 0:
		return "Отметьте, сколько времени заняла первая попытка. Удобно ли повторять это каждую неделю?"
	case r.minutes < 5:
		return fmt.Sprintf("У вас %d мин. в неделю. Отметьте в календаре, когда сможете начать.", r.minutes)
	case r.minutes < 2*r.session:
		return fmt.Sprintf("Попробуйте выделить на первое занятие до %d мин.", r.session)
	}
	// Suggest at most three sessions. Leave the remainder unscheduled.
	count := min(3, r.minutes/r.session)
	times := "два подхода"
	if count == 3 {
		times = "три подхода"
	}
	if rest := r.minutes - count*r.session; rest > 0 {
		return fmt.Sprintf("Из %d мин. в неделю попробуйте выделить %s по %d мин., оставив %d мин. в запасе.", r.minutes, times, r.session, rest)
	}
	return fmt.Sprintf("Ваши %d мин. в неделю можно разделить на %s по %d мин.", r.minutes, times, r.session)
}
