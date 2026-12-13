.PHONY: up dev down logs config migrate research-import research-check sqlc test integration lint build e2e

up:
	docker compose up --build -d

dev:
	docker compose -f compose.yaml -f compose.dev.yaml up --build -d

down:
	docker compose down

logs:
	docker compose logs --tail=80 -f

config:
	docker compose config --quiet
	docker compose -f compose.yaml -f compose.dev.yaml config --quiet

# Commands below run natively. Set DATABASE_URL for migration and import.
migrate:
	cd backend && go run ./cmd/migrate

research-import:
	cd backend && go run ./cmd/research

research-check:
	cd backend && go run ./cmd/research check

sqlc:
	cd backend && sqlc generate

test:
	cd backend && go test ./...

integration:
	cd backend && go test -count=1 -tags=integration ./...

lint:
	cd backend && go vet ./...
	cd apps/web && pnpm typecheck && pnpm lint

build:
	cd backend && go build ./cmd/...
	cd apps/web && pnpm build

e2e:
	cd apps/web && pnpm e2e
