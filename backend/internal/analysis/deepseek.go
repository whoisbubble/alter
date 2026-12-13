package analysis

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	db "alter/db/generated"
	"alter/prompts"
)

const (
	deepSeekOrigin = "https://api.deepseek.com"
	flashModel     = "deepseek-flash"
	maxTokens      = 2000
	maxAttempts    = 3
)

// Test servers are restricted to loopback. The production constructor fixes
// both the host and model, even if a caller controls the configuration.
type deepSeek struct {
	origin, key string
	live        bool
	timeout     time.Duration
	observe     func(attempt)
}

// Only expose Generate. In particular, raw story normalization stays local.
type previewProvider struct{ client deepSeek }

func (p previewProvider) Generate(ctx context.Context, profile Profile, plan Plan, src []db.SourcesRow) (Preview, error) {
	return p.client.Generate(ctx, profile, plan, src)
}

func (previewProvider) Format(state fmt.State, _ rune) {
	_, _ = io.WriteString(state, "DeepSeek("+flashModel+")")
}

var bearerToken = regexp.MustCompile(`^[a-zA-Z0-9._~+/-]+=*$`)

// NewDeepSeek validates worker configuration without making a network request.
// Callers must check consent and reserve a job budget before calling Generate.
func NewDeepSeek(key, model string) (AIProvider, error) {
	if model != flashModel || len(key) > 512 || !bearerToken.MatchString(key) {
		return nil, errDisabled
	}
	return previewProvider{client: deepSeek{
		live: true, origin: deepSeekOrigin, key: key, timeout: 18 * time.Second,
		observe: func(a attempt) {
			slog.Info("deepseek preview", "request_id", a.RequestID, "model", a.Model,
				"prompt_version", "v1", "prompt_sha256", a.PromptHash, "status", a.HTTPStatus,
				"elapsed_ms", a.Elapsed.Milliseconds(), "input_tokens", a.Usage.Input,
				"cached_tokens", a.Usage.Hit, "output_tokens", a.Usage.Output,
				"estimated_peak_nano_usd", a.PeakNanoUSD)
		},
	}}, nil
}

type attempt struct {
	RequestID, Model, PromptHash string
	HTTPStatus                   int
	Elapsed                      time.Duration
	Usage                        usage
	PeakNanoUSD                  int64
}
type usage struct {
	Input  int64 `json:"prompt_tokens"`
	Hit    int64 `json:"prompt_cache_hit_tokens"`
	Output int64 `json:"completion_tokens"`
}
type completion struct {
	ID      string `json:"id"`
	Model   string `json:"model"`
	Usage   usage  `json:"usage"`
	Choices []struct {
		Finish  string `json:"finish_reason"`
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
}

var (
	errUnavailable = errors.New("temporary provider failure")
	errDisabled    = errors.New("live provider disabled")
	errRejected    = errors.New("provider declined request")
)

func (c deepSeek) enabled() bool {
	if c.key == "" || c.timeout <= 0 {
		return false
	}
	if c.live {
		return c.origin == deepSeekOrigin
	}
	u, err := url.Parse(c.origin)
	if err != nil || u.Scheme != "http" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.Port() == "" {
		return false
	}
	ip, err := netip.ParseAddr(u.Hostname())
	if err != nil || !ip.IsLoopback() {
		return false
	}
	return true
}

var privateText = regexp.MustCompile(`(?i)(меня зовут|мо[её] имя|мо[яй] (?:почта|телефон)|мой номер|телефон\s*[:+]|(?:^|[^\pL])(?:инн|фио|снилс)(?:[^\pL]|$)|[\pL0-9-]+\.(?:ru|рф|me|com|org|net|io)(?:[^\pL]|$))`)

// CanSendToDeepSeek screens the fields shared with the provider. This catches
// common explicit identifiers, but cannot make arbitrary free text anonymous.
func (p Profile) CanSendToDeepSeek() bool {
	if !p.Valid(true) || p.Risk() {
		return false
	}
	for _, field := range []string{p.Goal, p.Occupation, p.Past, p.Routine, p.Dream, p.Barrier, p.Resource} {
		text := compact(field)
		if contact.MatchString(text) || privateText.MatchString(text) || ageInStory.MatchString(text) ||
			blocked.MatchString(text) || instruction.MatchString(text) {
			return false
		}
	}
	return true
}

func (c deepSeek) Generate(ctx context.Context, p Profile, plan Plan, sources []db.SourcesRow) (Preview, error) {
	if !c.enabled() {
		return Preview{}, errDisabled
	}
	if !p.CanSendToDeepSeek() || len(sources) > 8 || plan != p.Plan() {
		return Preview{}, ErrOutput
	}
	p = p.normalized()
	facts := map[string]any{"priorities": p.Priorities}
	if p.Minutes > 0 {
		facts["minutes"] = p.Minutes
	}
	user := map[string]string{"goal": p.Goal}
	for field, val := range map[string]string{"occupation": p.Occupation, "past": p.Past, "routine": p.Routine, "dream": p.Dream, "barrier": p.Barrier, "resource": p.Resource} {
		if val != "" {
			user[field] = val
		}
	}
	evidence := make([]map[string]string, 0, len(sources))
	for _, s := range sources {
		evidence = append(evidence, map[string]string{"id": s.ID, "summary": s.Summary, "limitation": s.Limitation})
	}
	// Neither age nor display name is needed. This allowlist is not anonymization.
	body, err := json.Marshal(map[string]any{"FACTS": facts, "USER_TEXT": user, "PLAN": plan, "EVIDENCE": evidence})
	if err != nil || len(body) > 16<<10 {
		return Preview{}, ErrOutput
	}
	return requestModel(ctx, c, prompts.Preview(), body, func(content string) (Preview, error) {
		return fromModel(content, p, sources)
	})
}

// All attempts share the same deadline. A repair consumes one attempt.
// Parse and validate the content before anything may leave this adapter.
func requestModel[T any](ctx context.Context, c deepSeek, system string, body []byte, parse func(string) (T, error)) (T, error) {
	var zero T
	if !c.enabled() {
		return zero, errDisabled
	}
	client := &http.Client{Timeout: min(c.timeout, 18*time.Second), Transport: &http.Transport{DisableKeepAlives: true, MaxResponseHeaderBytes: 16384}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	defer client.CloseIdleConnections()
	repaired := false
	for i := range maxAttempts {
		content, e := c.call(ctx, client, system, string(body))
		if e == nil {
			if out, err := parse(content); err == nil {
				return out, nil
			}
			e = ErrOutput
		}
		if errors.Is(e, ErrOutput) && !repaired && i+1 < maxAttempts {
			// No raw provider content, rejected claims or reasoning goes back into prompts.
			repaired = true
			system += "\nПредыдущий ответ не прошёл проверку формата. Составь новый JSON по исходным данным и точной схеме."
			continue
		}
		if !errors.Is(e, errUnavailable) || i+1 == maxAttempts || repaired {
			return zero, e
		}
		// Small bounded jitter prevents synchronized retries in the same worker.
		select {
		case <-ctx.Done():
			return zero, ctx.Err()
		case <-time.After((200 * time.Millisecond << i) + time.Duration(rand.IntN(100))*time.Millisecond):
		}
	}
	return zero, ErrOutput
}

var opaqueID = regexp.MustCompile(`^[a-zA-Z0-9._-]{1,128}$`)

func (c deepSeek) call(ctx context.Context, client *http.Client, system, user string) (string, error) {
	body, err := json.Marshal(map[string]any{
		"model": flashModel, "max_tokens": maxTokens, "stream": false,
		"thinking":        map[string]string{"type": "disabled"},
		"response_format": map[string]string{"type": "json_object"},
		"messages":        []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": user}},
	})
	if err != nil {
		return "", ErrOutput
	}
	req, err := http.NewRequestWithContext(ctx, "POST", c.origin+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return "", errDisabled
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.key)
	start := time.Now()
	record := attempt{Model: flashModel, PromptHash: fmt.Sprintf("%x", sha256.Sum256([]byte(system)))}
	defer func() {
		if c.observe != nil {
			record.Elapsed = time.Since(start)
			c.observe(record)
		}
	}()
	res, err := client.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		return "", errUnavailable
	}
	defer res.Body.Close()
	record.HTTPStatus = res.StatusCode
	if res.StatusCode == 429 || res.StatusCode >= 500 {
		return "", errUnavailable
	}
	if res.StatusCode != 200 {
		return "", errRejected
	}
	const capBytes = 96 << 10
	raw, err := io.ReadAll(io.LimitReader(res.Body, capBytes+1))
	if err != nil {
		return "", errUnavailable
	}
	var out completion
	if len(raw) > capBytes || json.Unmarshal(raw, &out) != nil {
		return "", ErrOutput
	}
	if opaqueID.MatchString(out.ID) && !strings.Contains(out.ID, c.key) {
		record.RequestID = out.ID
	}
	if out.Model != flashModel || len(out.Choices) != 1 {
		return "", ErrOutput
	}
	u := out.Usage
	if u.Input < 0 || u.Input > 1<<20 || u.Output < 0 || u.Output > maxTokens || u.Hit < 0 || u.Hit > u.Input {
		return "", ErrOutput
	}
	record.Usage = u
	// December 2026 peak tariff in nano-USD per token, without web tools.
	record.PeakNanoUSD = 6*u.Hit + 300*(u.Input-u.Hit) + 1200*u.Output
	if out.Choices[0].Finish == "content_filter" {
		return "", errRejected
	}
	if out.Choices[0].Finish != "stop" {
		return "", ErrOutput
	}
	return out.Choices[0].Message.Content, nil
}

var (
	marker      = regexp.MustCompile(` \[([a-z][a-z0-9_-]{0,40})\]$`)
	unsupported = regexp.MustCompile(`(?i)(\p{N}|\[|\]|doi\b|исследован|уч[её]ные|статистик|метаанализ|доказан|процент|по данным|рубл|[₽$])`)
)

func invalidModelText(text string) bool {
	return unsupported.MatchString(text) || contact.MatchString(text) || privateText.MatchString(text)
}

// Only trusted database text may describe evidence. Each selected ID must
// have one matching citation in an observation, with no dangling references.
func fromModel(content string, p Profile, src []db.SourcesRow) (Preview, error) {
	o, err := Decode([]byte(content), src)
	if err != nil || !o.grounded(p) {
		return Preview{}, ErrOutput
	}
	if invalidModelText(strings.Replace(o.Headline, p.Goal, "", 1)) || invalidModelText(o.Step) {
		return Preview{}, ErrOutput
	}
	for _, pt := range o.Timeline {
		if invalidModelText(pt.Text) || pt.Months > 0 && !strings.HasPrefix(pt.Text, "Если ") {
			return Preview{}, ErrOutput
		}
	}
	used := map[string]bool{}
	for i, obs := range o.Observations {
		plain := marker.ReplaceAllString(obs.Text, "")
		if invalidModelText(obs.Title) || invalidModelText(plain) {
			return Preview{}, ErrOutput
		}
		if cite := marker.FindStringSubmatch(obs.Text); cite != nil {
			id := cite[1]
			if used[id] || !slices.Contains(o.SourceIDs, id) {
				return Preview{}, ErrOutput
			}
			text, ok := evidence(src, method{id, plain})
			if !ok {
				return Preview{}, ErrOutput
			}
			o.Observations[i].Text = text
			used[id] = true
		}
	}
	if len(used) != len(o.SourceIDs) || o.Validate(src) != nil {
		return Preview{}, ErrOutput
	}
	return o, nil
}
