package analysis

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"

	"alter/prompts"
)

var _ Structurer = deepSeek{}

// This contract is restricted to loopback for synthetic tests.
// The public endpoint never forwards a free-form story here.
func (c deepSeek) Structure(ctx context.Context, raw string) (Structure, error) {
	if c.live || !c.enabled() {
		return Structure{}, errDisabled
	}
	p, parts, err := storyInput(raw)
	if err != nil {
		return Structure{}, err
	}
	if len(parts) == 0 {
		return complete(p)
	}
	body, err := json.Marshal(map[string]any{"USER_TEXT": parts, "HAS_WEEKLY_TIME": p.Minutes > 0})
	if err != nil || len(body) > 16<<10 {
		return Structure{}, ErrOutput
	}
	return requestModel(ctx, c, prompts.Normalize(), body, func(content string) (Structure, error) {
		return selectFragments(content, p, parts)
	})
}

// A model can only select existing fragment indices. It cannot supply any
// new text, amounts, age, names, account data or arbitrary follow-up question.
func selectFragments(content string, p Profile, parts []string) (Structure, error) {
	raw := []byte(content)
	if len(raw) > 2048 || !utf8.Valid(raw) || !json.Valid(raw) || !objectKeys(json.NewDecoder(bytes.NewReader(raw)),
		"occupation", "past", "routine", "goal", "dream", "barrier", "resource", "question") {
		return Structure{}, ErrOutput
	}
	var pick struct {
		Occupation, Past, Routine, Goal, Dream, Barrier, Resource int
		Question                                                  string
	}
	if json.Unmarshal(raw, &pick) != nil {
		return Structure{}, ErrOutput
	}
	seen := map[int]bool{}
	for _, field := range []struct {
		index int
		dst   *string
		limit int
	}{
		{pick.Occupation, &p.Occupation, 60},
		{pick.Past, &p.Past, 160},
		{pick.Routine, &p.Routine, 150},
		{pick.Goal, &p.Goal, 140},
		{pick.Dream, &p.Dream, 160},
		{pick.Barrier, &p.Barrier, 160},
		{pick.Resource, &p.Resource, 160},
	} {
		i := field.index
		if i == 0 {
			continue
		}
		if i < 0 || i > len(parts) || seen[i] {
			return Structure{}, ErrOutput
		}
		seen[i] = true
		part := parts[i-1]
		if field.dst == &p.Goal {
			if m := goalCue.FindStringSubmatch(prefix.ReplaceAllString(part, "")); m != nil {
				part = m[1]
			}
			if strings.HasPrefix(strings.ToLower(part), "не хочу ") {
				return Structure{}, ErrOutput
			}
		}
		if !safeText(part, field.limit) {
			return Structure{}, ErrOutput
		}
		*field.dst = firstUpper(part)
	}
	out, err := complete(p)
	if err != nil {
		return Structure{}, ErrOutput
	}
	question := ""
	if p.Goal == "" {
		question = "goal"
	} else if p.Minutes == 0 {
		question = "minutes"
	}
	if pick.Question != question {
		return Structure{}, ErrOutput
	}
	return out, nil
}
