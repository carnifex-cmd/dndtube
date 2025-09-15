# Authentication Setup for DND-Tube

This document explains how to set up Google OAuth 2.0 authentication for the DND-Tube project.

## Environment Variables

Create a `.env` file in the backend directory with the following variables:

```env
# Google OAuth 2.0 Configuration
GOOGLE_CLIENT_ID=your_google_client_id_here
GOOGLE_CLIENT_SECRET=your_google_client_secret_here
GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/callback

# YouTube Data API (for accessing YouTube content)
YOUTUBE_API_KEY=your_youtube_api_key_here

# Database Configuration
DATABASE_URL=./database.sqlite

# Server Configuration
PORT=3000
NODE_ENV=development

# Optional: Frontend URL (for redirects)
FRONTEND_URL=http://localhost:3001
```

## Google Cloud Console Setup

1. **Create a Google Cloud Project:**
   - Go to [Google Cloud Console](https://console.cloud.google.com/)
   - Create a new project or select an existing one

2. **Enable APIs:**
   - Enable the "Google+ API" or "People API"
   - Enable the "YouTube Data API v3"

3. **Configure OAuth Consent Screen:**
   - Go to "APIs & Services" > "OAuth consent screen"
   - Choose "External" for user type (unless you have a Google Workspace)
   - Fill in the required fields:
     - App name: "DND-Tube"
     - User support email: your email
     - Developer contact email: your email
   - Add scopes:
     - `userinfo.email`
     - `userinfo.profile`
     - `youtube.readonly`

4. **Create OAuth 2.0 Credentials:**
   - Go to "APIs & Services" > "Credentials"
   - Click "Create Credentials" > "OAuth client ID"
   - Choose "Web application"
   - Add authorized redirect URIs:
     - `http://localhost:3000/api/auth/callback` (for development)
     - `https://your-domain.com/api/auth/callback` (for production)
   - Copy the Client ID and Client Secret

5. **Create API Key (for YouTube Data API):**
   - Go to "APIs & Services" > "Credentials"
   - Click "Create Credentials" > "API key"
   - Restrict the key to "YouTube Data API v3"
   - Copy the API key

## API Endpoints

### Authentication Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/auth/login` | Initiates Google OAuth login flow |
| GET | `/api/auth/callback` | Handles OAuth callback from Google |
| GET | `/api/auth/user/:googleId` | Get user information |
| GET | `/api/auth/token/:googleId` | Get valid access token for user |
| POST | `/api/auth/refresh/:googleId` | Manually refresh access token |
| DELETE | `/api/auth/logout/:googleId` | Revoke tokens and logout user |
| GET | `/api/auth/status` | Check authentication service status |

### Usage Examples

#### 1. Initiate Login
```javascript
// Redirect user to this endpoint
window.location.href = '/api/auth/login';
```

#### 2. Handle Authentication Success
The callback endpoint returns JSON with user information:
```json
{
  "message": "Authentication successful",
  "user": {
    "id": "google_user_id",
    "email": "user@example.com",
    "name": "User Name",
    "picture": "https://profile-picture-url"
  },
  "tokens": {
    "expiresAt": "2024-01-01T12:00:00Z",
    "scope": "profile email youtube.readonly",
    "hasRefreshToken": true
  }
}
```

#### 3. Get User Information
```javascript
const response = await fetch('/api/auth/user/google_user_id');
const userData = await response.json();
```

#### 4. Get Access Token for API Calls
```javascript
const response = await fetch('/api/auth/token/google_user_id');
const { accessToken } = await response.json();

// Use this token for YouTube API calls
const youtubeResponse = await fetch('/api/youtube/videos/video_id', {
  headers: {
    'Authorization': `Bearer ${accessToken}`
  }
});
```

## Integration with YouTube Service

The auth service is designed to work seamlessly with the YouTube service:

```typescript
import AuthService from './auth.service';
import YouTubeService from './youtube.service';

// Get user's subscriptions
async function getUserSubscriptions(googleId: string) {
  const accessToken = await AuthService.getValidAccessToken(googleId);
  if (!accessToken) {
    throw new Error('User not authenticated');
  }
  
  return await YouTubeService.getUserSubscriptions(accessToken);
}
```

## Database Schema

The authentication system creates two tables:

### `users` table
- `id` (INTEGER PRIMARY KEY)
- `google_id` (TEXT UNIQUE) - Google user ID
- `email` (TEXT) - User email
- `name` (TEXT) - Full name
- `given_name` (TEXT) - First name
- `family_name` (TEXT) - Last name
- `picture` (TEXT) - Profile picture URL
- `locale` (TEXT) - User locale
- `created_at` (DATETIME)
- `updated_at` (DATETIME)

### `user_tokens` table
- `id` (INTEGER PRIMARY KEY)
- `user_id` (TEXT) - References users.google_id
- `access_token` (TEXT) - OAuth access token
- `refresh_token` (TEXT) - OAuth refresh token
- `expires_at` (DATETIME) - Token expiration
- `scope` (TEXT) - Granted scopes
- `created_at` (DATETIME)
- `updated_at` (DATETIME)

## Security Features

1. **CSRF Protection:** Uses state parameter to prevent CSRF attacks
2. **Token Refresh:** Automatically refreshes expired access tokens
3. **Secure Storage:** Tokens are stored securely in SQLite database
4. **Scope Limitation:** Only requests necessary permissions
5. **Token Revocation:** Properly revokes tokens on logout
6. **Error Handling:** Comprehensive error handling with meaningful messages

## Error Handling

The API returns standardized error responses:

```json
{
  "error": "Error Type",
  "message": "Human-readable error message",
  "code": "ERROR_CODE" // Optional error code
}
```

Common error codes:
- `INVALID_STATE` - Invalid or expired state parameter
- `OAUTH_EXCHANGE_FAILED` - Failed to exchange code for tokens
- `AUTH_CALLBACK_ERROR` - General callback error

## Testing

You can test the authentication flow:

1. Start your server: `npm start`
2. Visit: `http://localhost:3000/api/auth/login`
3. Complete Google OAuth flow
4. Check the callback response for user data
5. Test other endpoints with the returned Google ID

## Production Considerations

1. **HTTPS Required:** Google OAuth requires HTTPS in production
2. **Domain Verification:** Verify your domain in Google Console
3. **Environment Variables:** Use secure environment variable management
4. **Database Security:** Use proper database security measures
5. **Rate Limiting:** Implement rate limiting for auth endpoints
6. **Logging:** Add comprehensive logging for security monitoring

## Troubleshooting

### Common Issues

1. **"redirect_uri_mismatch" error:**
   - Ensure the redirect URI in Google Console exactly matches your `GOOGLE_REDIRECT_URI`
   - Don't forget the protocol (http/https)

2. **"invalid_client" error:**
   - Check that your Client ID and Client Secret are correct
   - Ensure they're properly set in environment variables

3. **"access_denied" error:**
   - User denied permission during OAuth flow
   - Check that your OAuth consent screen is properly configured

4. **Token refresh failures:**
   - Ensure you're requesting `access_type=offline` and `prompt=consent`
   - Check that refresh tokens are being stored properly

For additional help, check the Google OAuth 2.0 documentation or the project issues.
