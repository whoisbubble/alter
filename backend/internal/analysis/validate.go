package analysis

import (
	"bytes"
	"encoding/json"
	"slices"
	"strings"
	"unicode/utf8"

	db "alter/db/generated"
)

var factNames = []string{"past", "occupation", "priorities", "goal", "routine", "barrier", "resource", "dream", "minutes"}

func safeText(s string, limit int) bool {
	return compact(s) != "" && utf8.RuneCountInString(s) <= limit && s == compact(s) && !blocked.MatchString(s) && !danger.MatchString(s) && !instruction.MatchString(s)
}

func (o Preview) Validate(sources []db.SourcesRow) error {
	if !safeText(o.Headline, 220) || !safeText(o.Step, 420) || len(o.Observations) < 2 || len(o.Observations) > 3 || len(o.Timeline) != 3 || o.SourceIDs == nil || len(o.SourceIDs) > 8 {
		return ErrOutput
	}
	for i, pt := range o.Timeline {
		if pt.Months != []int{0, 12, 36}[i] || !safeText(pt.Text, 540) {
			return ErrOutput
		}
	}
	for _, obs := range o.Observations {
		if len(obs.Facts) == 0 || !safeText(obs.Title, 84) || !safeText(obs.Text, 750) {
			return ErrOutput
		}
		for i, f := range obs.Facts {
			if !slices.Contains(factNames, f) || slices.Contains(obs.Facts[:i], f) {
				return ErrOutput
			}
		}
	}
	for i, id := range o.SourceIDs {
		if id == "" || slices.Contains(o.SourceIDs[:i], id) || !slices.ContainsFunc(sources, func(s db.SourcesRow) bool { return s.ID == id }) {
			return ErrOutput
		}
	}
	return nil
}

// Go's default JSON decoder allows duplicate and case-insensitive object keys,
// and an omitted months field looks like a real "now" milestone. Check the
// exact object shapes before decoding field types and validating values.
func objectKeys(d *json.Decoder, shape ...string) bool {
	t, err := d.Token()
	if err != nil || t != json.Delim('{') {
		return false
	}
	seen := make(map[string]bool, len(shape))
	for d.More() {
		token, e := d.Token()
		key, ok := token.(string)
		if e != nil || !ok || !slices.Contains(shape, key) || seen[key] {
			return false
		}
		seen[key] = true
		switch key {
		case "timeline", "observations":
			t, e = d.Token()
			if e != nil || t != json.Delim('[') {
				return false
			}
			for d.More() {
				if key == "timeline" {
					if !objectKeys(d, "months", "text") {
						return false
					}
				} else if !objectKeys(d, "title", "text", "facts") {
					return false
				}
			}
			if _, e = d.Token(); e != nil {
				return false
			}
		default:
			var raw json.RawMessage
			if d.Decode(&raw) != nil || bytes.Equal(raw, []byte("null")) {
				return false
			}
		}
	}
	_, err = d.Token()
	return err == nil && len(seen) == len(shape)
}

func Decode(b []byte, src []db.SourcesRow) (Preview, error) {
	var p Preview
	if len(b) > 32<<10 || !utf8.Valid(b) || !json.Valid(b) || !objectKeys(json.NewDecoder(bytes.NewReader(b)), "headline", "observations", "timeline", "step", "sourceIds") {
		return Preview{}, ErrOutput
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if d.Decode(&p) != nil || p.Validate(src) != nil {
		return Preview{}, ErrOutput
	}
	return p, nil
}

func (o Preview) grounded(p Profile) bool {
	facts := map[string]bool{"goal": p.Goal != "", "past": p.Past != "", "occupation": p.Occupation != "", "priorities": true, "routine": p.Routine != "", "dream": p.Dream != "", "barrier": p.Barrier != "", "resource": p.Resource != "", "minutes": p.Minutes > 0}
	if !strings.Contains(o.Headline, p.Goal) {
		return false
	}
	for _, obs := range o.Observations {
		for _, f := range obs.Facts {
			if !facts[f] {
				return false
			}
		}
	}
	return true
}
