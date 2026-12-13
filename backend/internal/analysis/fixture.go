package analysis

import (
	"context"
	"fmt"
	"regexp"
	"strings"

	db "alter/db/generated"
)

// The first priority is chosen by the user. Match only actions they named in
// that domain. No plan is inferred from age, name or demographic signals.
var (
	design      = regexp.MustCompile(`(?i)(продуктов[а-яё]* дизайн|дизайн.*в продукт|дизайн интерфейс|ux[/ -]?ui)`)
	analytics   = regexp.MustCompile(`(?i)(аналитик|анализ данных)`)
	ownBusiness = regexp.MustCompile(`(?i)(сво[её] дело|стартап|сво[юя] студи|открыть (?:сво[юяй] )?(?:студи|магазин|мастерскую)|бизнес)`)
	watercolor  = regexp.MustCompile(`(?i)акварел`)
	visual      = regexp.MustCompile(`(?i)(рисова|рисунк|рисую|эскиз|иллюстрац|живопис|картин|холст|скетч)`)
	writing     = regexp.MustCompile(`(?i)(рассказ|роман|писать|стих|повест|сценарий|книг)`)
	music       = regexp.MustCompile(`(?i)(песн|трек|гитар|аккорд|музык|фортепиано|мелоди)`)
	returning   = regexp.MustCompile(`(?i)(верну[тлс]|возвращ|после (перерыва|декрета))`)
	pair        = regexp.MustCompile(`(?i)(вдво[её]м|время для двоих)`)
	language    = regexp.MustCompile(`(?i)(язык|английск|китайск|итальянск|испанск|немецк|французск|корейск|японск)`)
	travel      = regexp.MustCompile(`(?i)(путешеств|маршрут|поездк|поход|поехать|в горах|в горы)`)
)

// Classify a goal before reading evidence. The same topic selects the
// projection after retrieval, so the two cannot silently drift apart.
func (p Profile) topic() string {
	if len(p.Priorities) == 0 || p.Goal == "" {
		return "goal"
	}
	switch p.Priorities[0] {
	case "Творчество":
		return "create"
	case "Карьера":
		return "work"
	case "Близкие":
		return "family"
	case "Обучение", "Отдых":
		if watercolor.MatchString(p.Goal) || visual.MatchString(p.Goal) {
			return "create"
		}
		if p.Priorities[0] == "Обучение" {
			return "learning"
		}
		if travel.MatchString(p.Goal) {
			return "travel"
		}
		return "rest"
	case "Движение":
		return "motion"
	default:
		return "goal"
	}
}

func (p Profile) ResearchQuery() (string, []string) {
	p = p.normalized()
	tags := []string{"goal", p.topic()}
	if p.Barrier != "" {
		tags = append(tags, "barrier")
	}
	if p.Dream != "" {
		tags = append(tags, "dream")
	}
	return p.Goal, tags
}

func (p Profile) Plan() Plan {
	generic := Plan{"goal", "записать, что изменилось бы в вашем обычном дне, если бы желание сбылось", "сравнить сегодняшний день с тем, который вы описали", "решить, какие перемены хочется сохранить"}
	p = p.normalized()
	if p.Goal == "" {
		return generic
	}
	switch p.subject(p.topic()) {
	case "watercolor":
		return Plan{"create", "смешать цвет неба за окном и закрасить им лист размером с открытку", "собрать серию акварелей одного вида в разную погоду", "выбрать любимый этюд и сделать по нему открытку"}
	case "drawing":
		return Plan{"create", "сделать быстрый эскиз карандашом или на планшете", "собрать серию иллюстраций", "показать подборку человеку, чьё мнение вам интересно"}
	case "music":
		return Plan{"create", "записать короткий музыкальный отрывок на диктофон", "собрать подборку пробных записей", "устроить первое прослушивание для друзей"}
	case "writing":
		return Plan{"create", "начать с первого абзаца и прочесть его вслух", "собрать несколько текстов для первой редакции", "дать текст первому читателю и обсудить впечатления"}
	case "create":
		return Plan{"create", "сделать одну деталь из того, что уже есть под рукой", "собрать серию первых работ", "выбрать одну работу, которую хочется показать друзьям"}
	case "return":
		return Plan{"work", "найти в вакансии знакомую задачу и описать в резюме один пример из своего опыта", "подготовить резюме для подходящей вакансии и решить, стоит ли откликнуться", "сравнить несколько предложений по графику и содержанию работы"}
	case "promotion":
		return Plan{"work", "описать одну задачу, где вы уже взяли на себя больше ответственности", "собрать примеры своего вклада", "обсудить с руководителем следующую должность"}
	case "design":
		return Plan{"work", "выбрать привычное приложение и набросать, как упростить в нём одно действие", "собрать портфолио с прототипом и результатами первой проверки на пользователях", "сравнить работу в продуктовой команде и в студии на примере похожей задачи"}
	case "analytics":
		return Plan{"work", "открыть учебную таблицу продаж и сравнить два месяца по числу заказов", "подготовить для портфолио разбор данных с графиком и выводами", "сравнить задачи продуктового аналитика с работой в отделе продаж или маркетинга"}
	case "business":
		return Plan{"work", "описать услугу одним предложением и спросить потенциального клиента, в каком случае она пригодилась бы", "проверить интерес к услуге на нескольких разговорах с потенциальными клиентами", "сравнить, какие задачи вам хочется оставить себе и для каких нужна команда"}
	case "work":
		return Plan{"work", "найти интересную вакансию и отметить в ней знакомую задачу", "собрать портфолио из пробных задач", "сравнить два направления на основе собственного опыта"}
	case "couple":
		return Plan{"family", "выбрать вдвоём время для разговора и спросить друг друга «Что тебя сегодня порадовало?»", "найти любимый способ побыть вдвоём даже в занятую неделю", "сохранить общую традицию, которая нравится вам обоим"}
	case "family":
		return Plan{"family", "предложить удобное время для разговора без отвлечений", "найти удобный для всех формат встреч", "обсудить, какую совместную традицию хочется сохранить"}
	case "language":
		return Plan{"learning", "разобрать одну фразу из интересного вам диалога", "составить собственный диалог на знакомую тему", "попробовать поговорить без подсказок в разговорном клубе"}
	case "learning":
		return Plan{"learning", "разобрать одно вводное задание", "сделать самостоятельный учебный проект", "попробовать применить новый навык в реальной задаче"}
	case "travel":
		return Plan{"travel", "выбрать один доступный маршрут на свободный день", "собрать список любимых маршрутов", "решить, какие поездки хочется повторять"}
	case "rest":
		return Plan{"rest", "устроить паузу у окна с чашкой чая, оставив телефон в другой комнате", "понять, в какое время дня вам проще всего отложить дела", "сохранить в расписании время для себя даже в загруженные недели"}
	case "agency":
		return Plan{"goal", "выбрать одно дело, которое хочется решить самостоятельно", "сравнить несколько своих решений и вспомнить, как вы их принимали", "взять на себя дело, которое раньше приходилось поручать другим"}
	case "motion":
		return Plan{"motion", "выбрать подходящее время и место для любимого занятия", "найти время для занятий, которое редко приходится переносить", "сравнить, как вам нравится заниматься в одиночку и в компании"}
	default:
		return generic
	}
}

type Fixture struct{}

var _ AIProvider = Fixture{}

type method struct {
	id, question string
}

func approach(topic string) method {
	switch topic {
	case "learning":
		return method{"spacing", "В какой другой день можно вернуться к тому же заданию?"}
	case "rest":
		return method{"pauses", "Меняется ли ваша усталость после короткой паузы?"}
	case "motion":
		return method{"activity", "Где и когда вам удобно повторить занятие?"}
	case "work":
		return method{"time", "Какой день недели вам проще всего освободить для этого?"}
	case "create":
		return method{"monitor", "Что стоит отметить в черновике, чтобы позже увидеть изменения?"}
	default:
		return method{"goals", "Какая перемена первой подскажет вам, что дело сдвинулось?"}
	}
}

// Resolve in the retrieved snapshot, never by inventing a missing citation.
// The summary and limitation remain editorial text, not model output.
func evidence(sources []db.SourcesRow, m method) (string, bool) {
	for _, s := range sources {
		if s.ID == m.id && s.Year > 0 && s.Summary != "" && s.Limitation != "" {
			return fmt.Sprintf("%s %s (%d). %s", m.question, strings.TrimSuffix(s.Summary, "."), s.Year, s.Limitation), true
		}
	}
	return m.question, false
}

func (Fixture) Generate(ctx context.Context, p Profile, plan Plan, sources []db.SourcesRow) (Preview, error) {
	if err := ctx.Err(); err != nil {
		return Preview{}, err
	}
	if !p.Valid(true) || p.Risk() {
		return Preview{}, ErrOutput
	}
	p = p.normalized()
	headline := "Ваша цель — " + p.Goal
	if p.Goal == "" {
		out := clarification(p)
		return out, out.Validate(sources)
	}
	if p.Minutes > 0 && p.Minutes < 5 {
		plan.Trial = "выбрать ближайший удобный момент для первой попытки"
	}
	var intro string
	facts := []string{"priorities", "goal"}
	rhythm := p.rhythm()
	if p.Routine != "" {
		intro = "В вашем расписании есть «" + p.Routine + "». Когда удобнее начать, до этого или сразу после?"
		if rhythm.afterBedtime {
			intro = "Вы написали «" + p.Routine + "». Если время отбоя меняется, можно начать, когда дома станет тихо. Если устали, оставьте этот вечер для отдыха."
		}
		facts = append(facts, "routine")
	} else if p.Occupation != "" {
		intro = "Сейчас у вас в расписании «" + p.Occupation + "». В какой день легче всего найти время для себя?"
		facts = append(facts, "occupation")
	} else {
		// With the quick start we know the goal and little else.
		switch p.subject(plan.Topic) {
		case "rest":
			intro = "Если отдых всё время откладывается, поставьте его в календарь перед первым делом дня. Что придётся перенести?"
		case "watercolor":
			intro = "Можно рисовать в два приёма. Пока есть время, закрасьте небо. Когда краска высохнет, добавьте силуэт дерева или крыши."
		case "return":
			intro = "Попробуйте мысленно прожить день на новой работе. Устраивает ли вас время начала и конца смены? Сколько займёт дорога?"
		case "couple":
			intro = "За ужином легко перейти к списку покупок. Договоритесь оставить первые минуты для разговора о том, как прошёл день у каждого."
		default:
			intro = "Когда на этой неделе вы могли бы попробовать " + plan.Trial + "?"
		}
	}
	if len(p.Priorities) > 1 {
		intro += " Как совместить это с другими приоритетами (" + strings.Join(p.Priorities[1:], ", ") + ")?"
	}
	title := "Место в расписании"
	if p.Past != "" {
		title = "Как прошлый опыт связан с целью"
		link := "Что из того опыта пригодится на пути к цели «" + p.Goal + "»?"
		switch p.subject(plan.Topic) {
		case "design":
			link = "Приходилось ли тогда осваивать незнакомый сервис? Если что-то пришлось долго искать, этот случай можно взять для первого разбора интерфейса."
		case "analytics":
			link = "Какие цифры помогли бы вам тогда? Попробуйте сформулировать вопрос, на который можно ответить по данным."
		case "business":
			link = "Какая услуга сэкономила бы вам время в тот момент? Обсудите её с теми, кто был в похожей ситуации."
		}
		intro = "Вы упомянули «" + p.Past + "». " + link + " " + intro
		facts = append(facts, "past")
	}
	obs := []Observation{{title, intro, facts}}
	ids := []string{}
	if p.Barrier != "" {
		alternative := "Вы отметили «" + p.Barrier + "». " + rhythm.recovery()
		text, ok := evidence(sources, method{"plan", alternative})
		if ok {
			ids = append(ids, "plan")
		}
		obs = append(obs, Observation{"Запасной вариант", text, []string{"barrier", "goal"}})
	}
	m := approach(plan.Topic)
	text, ok := evidence(sources, m)
	title = "Что проверить"
	if ok {
		ids = append(ids, m.id)
		title = "Что подсказывает исследование"
	}
	obs = append(obs, Observation{title, text, []string{"goal", "priorities"}})
	now := "Вы выбрали цель «" + p.Goal + "»."
	if p.Resource != "" {
		now = "Вы указали «" + p.Resource + "». Что из этого пригодится уже на этой неделе?"
	}
	step := "На этой неделе попробуйте " + plan.Trial + "."
	year := "Вы не указали, сколько времени у вас есть. Если найдётся время каждую неделю, можно " + plan.Marker + "."
	if p.Minutes > 0 {
		step = fmt.Sprintf("Попробуйте %s. На первый раз отведите до %d мин.", plan.Trial, rhythm.session)
		budget := p.Minutes * 52
		amount := fmt.Sprintf("%d ч", budget/60)
		if budget < 60 {
			amount = fmt.Sprintf("%d мин", budget)
		} else if budget%60 != 0 {
			amount += fmt.Sprintf(" %d мин", budget%60)
		}
		if p.Minutes < 5 {
			plan.Marker = "проверить, когда получается освободить время на само занятие"
		}
		year = fmt.Sprintf("Если выделять по %d мин в неделю, за 52 недели получится %s. За это время можно %s.", p.Minutes, amount, plan.Marker)
	}
	if rhythm.afterBedtime && plan.Topic == "create" && watercolor.MatchString(p.Goal) && (p.Minutes == 0 || p.Minutes >= 5) {
		step = "Запомните цвет неба до заката. Когда дома станет тихо, попробуйте смешать этот оттенок на палитре и закрасить им маленький лист."
		if p.Minutes > 0 {
			step += fmt.Sprintf(" Отведите на это до %d мин.", rhythm.session)
		}
	}
	later := "Если такой ритм подойдёт, можно " + plan.Next + "."
	if p.Dream != "" {
		later += " А как насчёт вашей мечты «" + p.Dream + "»? Что из этого вам пригодится через пять лет?"
	}
	out := Preview{headline, obs, []Point{{0, now}, {12, year}, {36, later}}, step, ids}
	return out, out.Validate(sources)
}

func clarification(p Profile) Preview {
	return Preview{"Уточните цель", []Observation{
		{"Какой результат важен", "Вы выбрали «" + p.Priorities[0] + "». Что именно хочется изменить?", []string{"priorities"}},
		{"Что уточнить", "В поле «Цель» оставьте только своё желание. Уберите ссылки и команды.", []string{"goal"}},
	}, []Point{{0, "Попробуйте описать цель своими словами."}, {12, "Для сценария на год пока мало данных."}, {36, "После уточнения цели здесь появится сценарий на три года."}},
		"Вернитесь к анкете и опишите, что вы хотите попробовать.", []string{}}
}
