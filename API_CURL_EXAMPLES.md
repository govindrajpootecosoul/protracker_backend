# Project Tracker API - cURL Examples

**Base URL:** `http://localhost:6510/api` (or `http://192.168.50.107:6510/api` for network access)

---

## 🔐 Authentication APIs

### 1. User Registration / Signup
```bash
curl --location 'http://localhost:6510/api/auth/signup' \
--header 'Content-Type: application/json' \
--data-raw '{
  "name": "John Doe",
  "email": "john@example.com",
  "password": "password123",
  "role": "user"
}'
```

### 2. User Login
```bash
curl --location 'http://localhost:6510/api/auth/login' \
--header 'Content-Type: application/json' \
--data-raw '{
  "email": "john@example.com",
  "password": "password123"
}'
```

### 3. Refresh Token
```bash
curl --location 'http://localhost:6510/api/auth/refresh-token' \
--header 'Content-Type: application/json' \
--data-raw '{
  "token": "your-refresh-token"
}'
```

---

**Note:** For complete API documentation, see `postman/ProjectTracker.postman_collection.json`

