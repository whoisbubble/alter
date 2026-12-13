package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

type Source struct {
	ID, DOI, Title, Summary, Limitation, License, Status, Verified string
	Year, Version                                                  int
	Tags                                                           []string
}

var doi = regexp.MustCompile(`^10\.[0-9]{4,9}/[a-z0-9._()/;-]+$`)

func check(items []Source) error {
	ids := map[string]bool{}
	dois := map[string]bool{}
	for _, s := range items {
		_, err := time.Parse("2006-01-02", s.Verified)
		if !doi.MatchString(s.DOI) || ids[s.ID] || dois[s.DOI] || s.ID == "" || s.Title == "" || s.Limitation == "" || s.Summary == "" || s.Version < 1 || len(s.Tags) == 0 || s.License != "metadata-summary" ||
			(s.Status != "draft" && s.Status != "verified" && s.Status != "rejected") || s.Status == "verified" && err != nil {
			return fmt.Errorf("invalid or duplicate source %s", s.ID)
		}
		ids[s.ID] = true
		dois[s.DOI] = true
	}
	return nil
}
func run() error {
	b, err := os.ReadFile("../research/seed/sources.json")
	if err != nil {
		return err
	}
	var items []Source
	if err = json.Unmarshal(b, &items); err != nil {
		return err
	}
	if err = check(items); err != nil {
		return err
	}
	if len(os.Args) > 1 && os.Args[1] == "check" {
		client := http.Client{Timeout: 12 * time.Second}
		for _, s := range items {
			r, e := client.Get("https://api.crossref.org/works/" + url.PathEscape(s.DOI))
			if e != nil {
				return e
			}
			var meta struct {
				Message struct {
					DOI       string
					Title     []string
					Published struct {
						Dates [][]int `json:"date-parts"`
					}
				}
			}
			e = json.NewDecoder(r.Body).Decode(&meta)
			r.Body.Close()
			if e != nil || !strings.EqualFold(meta.Message.DOI, s.DOI) || len(meta.Message.Title) == 0 {
				return fmt.Errorf("unverified DOI %s", s.DOI)
			}
			fmt.Println(s.ID, meta.Message.Published.Dates, meta.Message.Title[0])
		}
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if os.Getenv("DATABASE_URL") == "" {
		return errors.New("database required")
	}
	conn, err := pgx.Connect(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		for _, s := range items {
			_, err := tx.Exec(ctx, `INSERT INTO research_sources(id,doi,title,year,summary,limitation,tags,version,license,review_status,verified_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULLIF($11,'')::date)
 ON CONFLICT(id) DO UPDATE SET doi=excluded.doi,title=excluded.title,year=excluded.year,summary=excluded.summary,limitation=excluded.limitation,
 tags=excluded.tags,version=excluded.version,license=excluded.license,review_status=excluded.review_status,verified_at=excluded.verified_at
 WHERE research_sources.version<excluded.version`, s.ID, s.DOI, s.Title, s.Year, s.Summary, s.Limitation, s.Tags, s.Version, s.License, s.Status, s.Verified)
			if err != nil {
				return err
			}
		}
		return nil
	})
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "research command failed (%T)\n", err)
		os.Exit(1)
	}
}
