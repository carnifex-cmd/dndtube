import { Router, Request, Response } from 'express';
import AuthService from '../services/auth.service';

const router = Router();

/**
 * GET /api/auth/login
 * Initiates the Google OAuth 2.0 login flow
 * Redirects the user to Google's consent screen
 */
router.get('/login', async (req: Request, res: Response) => {
  try {
    // Check if the auth service is properly configured
    if (!AuthService.isConfigured()) {
      return res.status(500).json({
        error: 'Authentication service not configured',
        message: 'Google OAuth credentials are missing. Please check your environment variables.'
      });
    }

    // Generate the OAuth login URL with state parameter for CSRF protection
    const { url, state } = AuthService.generateLoginUrl();

    // Store state in session if using sessions, or return it for client-side storage
    // For this implementation, we're using the service's internal state store

    // Redirect to Google OAuth consent screen
    res.redirect(url);
  } catch (error) {
    console.error('Error generating login URL:', error);
    res.status(500).json({
      error: 'Login initialization failed',
      message: error instanceof Error ? error.message : 'An unknown error occurred'
    });
  }
});

/**
 * GET /api/auth/callback
 * Handles the OAuth callback from Google
 * Exchanges the authorization code for access and refresh tokens
 * Stores tokens in the database and returns user information
 */
router.get('/callback', async (req: Request, res: Response) => {
  try {
    const { code, state, error: oauthError } = req.query;

    // Handle OAuth errors from Google
    if (oauthError) {
      console.error('OAuth error from Google:', oauthError);
      return res.status(400).json({
        error: 'OAuth authorization failed',
        message: `Google OAuth error: ${oauthError}`,
        details: req.query.error_description || 'Authorization was denied or failed'
      });
    }

    // Validate required parameters
    if (!code || typeof code !== 'string') {
      return res.status(400).json({
        error: 'Missing authorization code',
        message: 'The authorization code is required but was not provided'
      });
    }

    if (!state || typeof state !== 'string') {
      return res.status(400).json({
        error: 'Missing state parameter',
        message: 'The state parameter is required for security validation'
      });
    }

    // Exchange the authorization code for tokens
    const { user, tokens } = await AuthService.exchangeCodeForTokens(code, state);

    // Successful authentication
    res.status(200).json({
      message: 'Authentication successful',
      user: {
        id: user.googleId,
        email: user.email,
        name: user.name,
        givenName: user.givenName,
        familyName: user.familyName,
        picture: user.picture,
        locale: user.locale
      },
      tokens: {
        expiresAt: tokens.expiresAt,
        scope: tokens.scope,
        hasRefreshToken: !!tokens.refreshToken
      },
      // For frontend redirect - you might want to redirect to a success page instead
      redirectUrl: '/dashboard'
    });

    // Alternative: Redirect to frontend with success indicator
    // res.redirect(`${process.env.FRONTEND_URL}/auth/success?user=${encodeURIComponent(user.googleId)}`);

  } catch (error) {
    console.error('Error in OAuth callback:', error);

    // Handle specific error types
    if (error instanceof Error) {
      if (error.message.includes('Invalid or expired state')) {
        return res.status(400).json({
          error: 'Invalid state parameter',
          message: 'The state parameter is invalid or expired. Please try logging in again.',
          code: 'INVALID_STATE'
        });
      }

      if (error.message.includes('OAuth error')) {
        return res.status(400).json({
          error: 'OAuth exchange failed',
          message: error.message,
          code: 'OAUTH_EXCHANGE_FAILED'
        });
      }
    }

    // Generic error response
    res.status(500).json({
      error: 'Authentication failed',
      message: 'An error occurred during the authentication process. Please try again.',
      code: 'AUTH_CALLBACK_ERROR'
    });

    // Alternative: Redirect to frontend with error indicator
    // res.redirect(`${process.env.FRONTEND_URL}/auth/error?message=${encodeURIComponent('Authentication failed')}`);
  }
});

/**
 * GET /api/auth/user/:googleId
 * Retrieve user information by Google ID
 * This endpoint can be used to check if a user exists and get their details
 */
router.get('/user/:googleId', async (req: Request, res: Response) => {
  try {
    const { googleId } = req.params;

    if (!googleId) {
      return res.status(400).json({
        error: 'Missing user ID',
        message: 'Google ID parameter is required'
      });
    }

    const user = await AuthService.getUser(googleId);

    if (!user) {
      return res.status(404).json({
        error: 'User not found',
        message: 'No user found with the provided Google ID'
      });
    }

    res.status(200).json({
      user: {
        id: user.googleId,
        email: user.email,
        name: user.name,
        givenName: user.givenName,
        familyName: user.familyName,
        picture: user.picture,
        locale: user.locale,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt
      }
    });
  } catch (error) {
    console.error('Error retrieving user:', error);
    res.status(500).json({
      error: 'Failed to retrieve user',
      message: error instanceof Error ? error.message : 'An unknown error occurred'
    });
  }
});

/**
 * GET /api/auth/token/:googleId
 * Get a valid access token for a user (refreshes if needed)
 * This endpoint is useful for other services that need to make YouTube API calls
 */
router.get('/token/:googleId', async (req: Request, res: Response) => {
  try {
    const { googleId } = req.params;

    if (!googleId) {
      return res.status(400).json({
        error: 'Missing user ID',
        message: 'Google ID parameter is required'
      });
    }

    const accessToken = await AuthService.getValidAccessToken(googleId);

    if (!accessToken) {
      return res.status(404).json({
        error: 'No valid token',
        message: 'No valid access token found for this user. User may need to re-authenticate.'
      });
    }

    res.status(200).json({
      accessToken,
      message: 'Valid access token retrieved'
    });
  } catch (error) {
    console.error('Error retrieving access token:', error);
    res.status(500).json({
      error: 'Failed to retrieve access token',
      message: error instanceof Error ? error.message : 'An unknown error occurred'
    });
  }
});

/**
 * POST /api/auth/refresh/:googleId
 * Manually refresh the access token for a user
 */
router.post('/refresh/:googleId', async (req: Request, res: Response) => {
  try {
    const { googleId } = req.params;

    if (!googleId) {
      return res.status(400).json({
        error: 'Missing user ID',
        message: 'Google ID parameter is required'
      });
    }

    const tokens = await AuthService.refreshAccessToken(googleId);

    if (!tokens) {
      return res.status(400).json({
        error: 'Refresh failed',
        message: 'Unable to refresh access token. User may need to re-authenticate.'
      });
    }

    res.status(200).json({
      message: 'Token refreshed successfully',
      tokens: {
        expiresAt: tokens.expiresAt,
        scope: tokens.scope
      }
    });
  } catch (error) {
    console.error('Error refreshing token:', error);
    
    if (error instanceof Error && error.message.includes('No refresh token')) {
      return res.status(400).json({
        error: 'No refresh token',
        message: 'No refresh token available for this user. User needs to re-authenticate.'
      });
    }

    res.status(500).json({
      error: 'Token refresh failed',
      message: error instanceof Error ? error.message : 'An unknown error occurred'
    });
  }
});

/**
 * DELETE /api/auth/logout/:googleId
 * Revoke tokens and log out a user
 * This will revoke the access token with Google and remove tokens from the database
 */
router.delete('/logout/:googleId', async (req: Request, res: Response) => {
  try {
    const { googleId } = req.params;

    if (!googleId) {
      return res.status(400).json({
        error: 'Missing user ID',
        message: 'Google ID parameter is required'
      });
    }

    const success = await AuthService.revokeTokens(googleId);

    if (!success) {
      return res.status(404).json({
        error: 'Logout failed',
        message: 'No tokens found for this user or revocation failed'
      });
    }

    res.status(200).json({
      message: 'Logout successful',
      details: 'Access tokens have been revoked and removed from the database'
    });
  } catch (error) {
    console.error('Error during logout:', error);
    res.status(500).json({
      error: 'Logout failed',
      message: error instanceof Error ? error.message : 'An unknown error occurred'
    });
  }
});

/**
 * GET /api/auth/status
 * Check the authentication service status
 */
router.get('/status', (req: Request, res: Response) => {
  const isConfigured = AuthService.isConfigured();
  
  res.status(200).json({
    status: isConfigured ? 'ready' : 'misconfigured',
    configured: isConfigured,
    message: isConfigured 
      ? 'Authentication service is properly configured'
      : 'Authentication service is missing required configuration',
    endpoints: {
      login: '/api/auth/login',
      callback: '/api/auth/callback',
      user: '/api/auth/user/:googleId',
      token: '/api/auth/token/:googleId',
      refresh: '/api/auth/refresh/:googleId',
      logout: '/api/auth/logout/:googleId',
      status: '/api/auth/status'
    }
  });
});

export default router;
