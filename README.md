# Project Tracker Backend

Node.js/Express backend API for the Project Tracker Portal.

## Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and update with your credentials:

```bash
cp .env.example .env
```

Edit `.env` with your actual values:
- MongoDB connection string
- Email configuration (SMTP or Microsoft Graph API)
- Server port and host settings

### 3. Email Configuration

#### Option A: SMTP (Gmail)
1. Get Gmail App Password: https://myaccount.google.com/apppasswords
2. Generate password for "Mail"
3. Update `.env`:
   ```env
   EMAIL_HOST=smtp.gmail.com
   EMAIL_PORT=587
   EMAIL_SECURE=false
   EMAIL_USER=your-email@gmail.com
   EMAIL_PASS=your-16-character-app-password
   EMAIL_FROM=your-email@gmail.com
   ```

#### Option B: Microsoft Graph API (Office 365)
1. Register app in Azure Portal
2. Get credentials and update `.env`:
   ```env
   TENANT_ID=your-tenant-id
   CLIENT_ID=your-client-id
   CLIENT_SECRET=your-client-secret
   ORGANIZER_EMAIL=your-email@yourdomain.com
   ```

### 4. Start Server

**Development:**
```bash
npm run dev
```

**Production:**
```bash
npm start
```

Server will run on `http://0.0.0.0:6510` (accessible on network)

## Network Access

The server listens on `0.0.0.0` to allow access from other devices on the same network.

**Windows Firewall Setup:**
To allow external access, run PowerShell as Administrator:
```powershell
New-NetFirewallRule -DisplayName "Allow Project Tracker Backend Port 6510" -Direction Inbound -Protocol TCP -LocalPort 6510 -Action Allow -Profile Any
```

## API Endpoints

See `postman/ProjectTracker.postman_collection.json` for API documentation.

For cURL examples, see `API_CURL_EXAMPLES.md` (if available).

## Troubleshooting

### Email Not Working
- Verify Microsoft Graph API credentials in `.env`:
  - `TENANT_ID`, `CLIENT_ID`, `CLIENT_SECRET`, `ORGANIZER_EMAIL`
- Check backend logs for email configuration status
- Ensure the email service has proper permissions

### Port Already in Use
- Stop any process using port 6510:
  ```powershell
  Get-NetTCPConnection -LocalPort 6510 | Stop-Process -Id (Get-NetTCPConnection -LocalPort 6510).OwningProcess -Force
  ```

## Features

- User authentication (JWT)
- Project & Task management
- Brand & Company management
- Team management
- Email notifications (Microsoft Graph API)
- Activity logging
- File uploads
