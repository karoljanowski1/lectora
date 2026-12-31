PROJECT := lectora-517017
REGION  := europe-west4
SERVICE := lectora-api
API_SA  := lectora-api@$(PROJECT).iam.gserviceaccount.com

.PHONY: help dev-api dev-web deploy-api deploy-web deploy api-url deploy-rules storage-cors storage-lifecycle

help:
	@echo "make dev-api     # Nest lokalnie (http://localhost:3000)"
	@echo "make dev-web     # Vite lokalnie (http://localhost:5173)"
	@echo "make deploy-api  # build w Cloud Build + wdrożenie $(SERVICE) na Cloud Run"
	@echo "make deploy-web  # build web z URL-em API z Cloud Run + Firebase Hosting"
	@echo "make deploy      # najpierw API, potem web"
	@echo "make api-url     # URL usługi $(SERVICE)"
	@echo "make deploy-rules # reguły i indeksy Firestore (firestore.rules, firestore.indexes.json)"
	@echo "make storage-cors # CORS bucketu nagrań z infra/storage-cors.json"
	@echo "make storage-lifecycle # reguła kasowania stt-output/ z infra/storage-lifecycle.json"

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

# Reguły Firestore (wszystko zablokowane dla klienta, decyzja 014) i indeks listy wykładów.
deploy-rules:
	firebase deploy --only firestore --project $(PROJECT)

# CORS bucketu nagrań: przeglądarka wysyła PUT-y do sesji resumable (decyzja 018).
storage-cors:
	gcloud storage buckets update gs://$(PROJECT)-recordings --cors-file=infra/storage-cors.json

# Cykl życia bucketu nagrań: surowe wyniki Speech (stt-output/) kasowane po 30 dniach.
storage-lifecycle:
	gcloud storage buckets update gs://$(PROJECT)-recordings --lifecycle-file=infra/storage-lifecycle.json
