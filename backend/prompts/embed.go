// Package prompts binds each model instruction to the build that uses it.
package prompts

import _ "embed"

//go:embed v1/common.md
var common string

//go:embed v1/preview.md
var preview string

//go:embed v1/preview_contract.md
var schema string

func Preview() string { return common + "\n" + preview + "\n" + schema }

//go:embed v1/normalize.md
var normalize string

func Normalize() string { return common + "\n" + normalize }
