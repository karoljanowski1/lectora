PROJECT := lectora-517017
REGION  := europe-west4
SERVICE := lectora-api
API_SA  := lectora-api@$(PROJECT).iam.gserviceaccount.com

.PHONY: help dev-api dev-web deploy-api deploy-web deploy api-url

help:
	@echo "make dev-api     # Nest lokalnie (http://localhost:3000)"
	@echo "make dev-web     # Vite lokalnie (http://localhost:5173)"
	@echo "make deploy-api  # build w Cloud Build + wdrożenie $(SERVICE) na Cloud Run"
	@echo "make deploy-web  # build web z URL-em API z Cloud Run + Firebase Hosting"
	@echo "make deploy      # najpierw API, potem web"
	@echo "make api-url     # URL usługi $(SERVICE)"

dev-api:
	npm --prefix api run start:dev

dev-web:
	npm --prefix web run dev

# Buduje obraz z api/Dockerfile w Cloud Build (Artifact Registry) i wdraża nową rewizję.
deploy-api:
	gcloud run deploy $(SERVICE) \
	  --source api \
	  --project $(PROJECT) \
	  --region $(REGION) \
	  --service-account $(API_SA) \
	  --allow-unauthenticated \
	  --timeout 300 --memory 512Mi --cpu 1 \
	  --min-instances 0 --max-instances 3 \
	  --env-vars-file api/env.prod.yaml \
	  --quiet

api-url:
	@gcloud run services describe $(SERVICE) --project $(PROJECT) --region $(REGION) --format='value(status.url)'

# VITE_API_URL ze środowiska ma pierwszeństwo przed web/.env.local, więc build trafia na Cloud Run.
# Konfiguracja Firebase (VITE_FIREBASE_*) idzie z web/.env.local.
deploy-web:
	@url=$$(gcloud run services describe $(SERVICE) --project $(PROJECT) --region $(REGION) --format='value(status.url)'); \
	  if [ -z "$$url" ]; then echo "Brak URL-a $(SERVICE) z Cloud Run (gcloud zalogowany? usługa wdrożona?)"; exit 1; fi; \
	  echo "VITE_API_URL=$$url"; \
	  VITE_API_URL=$$url npm --prefix web run build
	firebase deploy --only hosting --project $(PROJECT)

deploy: deploy-api deploy-web
