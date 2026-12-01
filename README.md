# muzik-downloader

Applicazione web full-stack per cercare anteprime e scaricare audio in MP3, FLAC, M4A o OPUS.

## Avvio rapido con Docker

1. Crea il file delle variabili d'ambiente:
   ```bash
   cp .env.example .env
   ```
2. Modifica `APP_PASSWORD` in `.env` con una password sicura.
3. Avvia il servizio:
   ```bash
   docker compose up -d --build
   ```
4. Il servizio ascolta solo in locale su `127.0.0.1:11434`. Configura il reverse proxy perché inoltri HTTPS a `http://127.0.0.1:11434`.

Esempio Nginx minimale:

```nginx
location / {
    proxy_pass http://127.0.0.1:11434;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

client_max_body_size 20m;
```

## Sviluppo locale

Backend:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
APP_PASSWORD="dev-password" uvicorn backend.main:app --reload --port 8000
```

Frontend (in un altro terminale):

```bash
cd frontend
pnpm install
pnpm run dev
```

La password scelta deve essere inserita nel campo dell'interfaccia e coincide con `APP_PASSWORD`.

## Aggiornamento

```bash
docker compose up -d --build
```

## Arresto

```bash
docker compose down
```
