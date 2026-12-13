package main

import (
	"slices"
	"testing"
)

func TestCheck(t *testing.T) {
	s := Source{ID: "test", DOI: "10.1234/only", Title: "Test", Summary: "Test", Limitation: "Test", Tags: []string{"test"}, Version: 1, License: "metadata-summary", Status: "verified", Verified: "2026-01-01"}
	if err := check([]Source{s}); err != nil {
		t.Fatal(err)
	}
	for name, change := range map[string]func(*Source){"license": func(s *Source) { s.License = "unknown" }, "doi": func(s *Source) { s.DOI = "invalid" }, "status": func(s *Source) { s.Status = "published" }, "date": func(s *Source) { s.Verified = "" }} {
		t.Run(name, func(t *testing.T) {
			b := s
			change(&b)
			if check([]Source{b}) == nil {
				t.Fatal("accepted invalid item")
			}
		})
	}
	duplicate := s
	duplicate.ID = "duplicate"
	if check(slices.Concat([]Source{s}, []Source{duplicate})) == nil {
		t.Fatal("duplicate DOI")
	}
}
