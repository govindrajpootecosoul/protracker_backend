# Backend Deployment Guide

## Git Repository Setup

### Initial Setup

1. **Create a new Git repository** (GitHub, GitLab, Bitbucket, etc.)
   - Repository name: `project-tracker-backend` (or your preferred name)

2. **Initialize Git in the backend folder:**

```bash
cd backend
git init
git add .
git commit -m "Initial commit: Project Tracker Backend"
```

3. **Add remote repository:**

```bash
git remote add origin https://github.com/yourusername/project-tracker-backend.git
# or
git remote add origin git@github.com:yourusername/project-tracker-backend.git
```

4. **Push to remote:**

```bash
git branch -M main
git push -u origin main
```

### Environment Variables

**IMPORTANT:** Never commit `.env` file to Git!

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```

2. Edit `.env` with your actual credentials:
   - MongoDB connection string
   - Microsoft Graph API credentials (or SMTP)
   - Server port and host settings

### Production Deployment

1. **Set environment variables** in your hosting platform:
   - Heroku: `heroku config:set KEY=value`
   - Railway: Environment variables in dashboard
   - AWS/DigitalOcean: Use .env file or environment variables

2. **Build and start:**
   ```bash
   npm install
   npm start
   ```

### Files Included in Git

- Source code (`src/`)
- Configuration files (`package.json`, etc.)
- Documentation (`README.md`, `DEPLOYMENT.md`)
- API examples (`API_CURL_EXAMPLES.md`)
- Postman collection (`postman/`)
- `.env.example` (template)

### Files Excluded from Git

- `.env` (actual credentials)
- `node_modules/`
- `uploads/` (user uploads)
- Log files
- Temporary files

