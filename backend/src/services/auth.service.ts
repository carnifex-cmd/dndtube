import axios from 'axios';
import crypto from 'crypto';
import sqlite3 from 'sqlite3';
import path from 'path';

// Google OAuth 2.0 configuration
interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scope: string[];
}

// Token response from Google
interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  token_type: string;
  id_token?: string;
}

// User info from Google
interface GoogleUserInfo {
  id: string;
  email: string;
  verified_email: boolean;
  name: string;
  given_name: string;
  family_name: string;
  picture: string;
  locale: string;
}

// Our user token model
export interface UserToken {
  id?: number;
  userId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date;
  scope: string;
  createdAt: Date;
  updatedAt: Date;
}

// Database user model
export interface User {
  id?: number;
  googleId: string;
  email: string;
  name: string;
  givenName: string;
  familyName: string;
  picture: string;
  locale: string;
  createdAt: Date;
  updatedAt: Date;
}

class AuthService {
  private db!: sqlite3.Database;
  private oauthConfig: GoogleOAuthConfig;
  private readonly stateStore = new Map<string, { timestamp: number; userId?: string }>();

  constructor() {
    // Initialize OAuth configuration
    this.oauthConfig = {
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/auth/callback',
      scope: [
        'https://www.googleapis.com/auth/userinfo.profile',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/youtube.readonly'
      ]
    };

    // Initialize database
    this.initializeDatabase();
  }

  private initializeDatabase(): void {
    const dbPath = path.join(process.cwd(), 'database.sqlite');
    this.db = new sqlite3.Database(dbPath, (err) => {
      if (err) {
        console.error('Error opening database:', err);
      } else {
        console.log('Connected to SQLite database');
        this.createTables();
      }
    });
  }

  private createTables(): void {
    // Create users table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        google_id TEXT UNIQUE NOT NULL,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        given_name TEXT,
        family_name TEXT,
        picture TEXT,
        locale TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create user_tokens table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS user_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        access_token TEXT NOT NULL,
        refresh_token TEXT,
        expires_at DATETIME NOT NULL,
        scope TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users (google_id)
      )
    `);

    // Create index for faster lookups
    this.db.run('CREATE INDEX IF NOT EXISTS idx_user_tokens_user_id ON user_tokens (user_id)');
    this.db.run('CREATE INDEX IF NOT EXISTS idx_users_google_id ON users (google_id)');
  }

  /**
   * Generate Google OAuth login URL
   */
  generateLoginUrl(): { url: string; state: string } {
    if (!this.oauthConfig.clientId) {
      throw new Error('Google OAuth client ID not configured');
    }

    // Generate CSRF protection state
    const state = crypto.randomBytes(32).toString('hex');
    const timestamp = Date.now();
    
    // Store state with timestamp for validation (expires in 10 minutes)
    this.stateStore.set(state, { timestamp });
    
    // Clean up expired states
    this.cleanupExpiredStates();

    const params = new URLSearchParams({
      client_id: this.oauthConfig.clientId,
      redirect_uri: this.oauthConfig.redirectUri,
      scope: this.oauthConfig.scope.join(' '),
      response_type: 'code',
      access_type: 'offline', // Request refresh token
      prompt: 'consent', // Force consent to get refresh token
      state
    });

    const url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    return { url, state };
  }

  /**
   * Exchange authorization code for tokens
   */
  async exchangeCodeForTokens(code: string, state: string): Promise<{ user: User; tokens: UserToken }> {
    // Validate state parameter
    if (!this.validateState(state)) {
      throw new Error('Invalid or expired state parameter');
    }

    if (!this.oauthConfig.clientId || !this.oauthConfig.clientSecret) {
      throw new Error('Google OAuth credentials not configured');
    }

    try {
      // Exchange code for tokens
      const tokenResponse = await axios.post<GoogleTokenResponse>(
        'https://oauth2.googleapis.com/token',
        {
          client_id: this.oauthConfig.clientId,
          client_secret: this.oauthConfig.clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: this.oauthConfig.redirectUri
        },
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        }
      );

      const { access_token, refresh_token, expires_in, scope } = tokenResponse.data;

      // Get user info from Google
      const userInfoResponse = await axios.get<GoogleUserInfo>(
        'https://www.googleapis.com/oauth2/v2/userinfo',
        {
          headers: {
            Authorization: `Bearer ${access_token}`
          }
        }
      );

      const userInfo = userInfoResponse.data;

      // Store or update user in database
      const user = await this.storeUser(userInfo);

      // Store tokens
      const tokens = await this.storeTokens(userInfo.id, {
        accessToken: access_token,
        refreshToken: refresh_token,
        expiresIn: expires_in,
        scope
      });

      // Clean up state
      this.stateStore.delete(state);

      return { user, tokens };
    } catch (error) {
      console.error('Error exchanging code for tokens:', error);
      
      if (axios.isAxiosError(error)) {
        const message = error.response?.data?.error_description || error.response?.data?.error || 'OAuth exchange failed';
        throw new Error(`OAuth error: ${message}`);
      }
      
      throw new Error('Failed to exchange authorization code for tokens');
    }
  }

  /**
   * Refresh access token using refresh token
   */
  async refreshAccessToken(userId: string): Promise<UserToken | null> {
    const currentTokens = await this.getUserTokens(userId);
    
    if (!currentTokens || !currentTokens.refreshToken) {
      throw new Error('No refresh token available for user');
    }

    try {
      const response = await axios.post<GoogleTokenResponse>(
        'https://oauth2.googleapis.com/token',
        {
          client_id: this.oauthConfig.clientId,
          client_secret: this.oauthConfig.clientSecret,
          refresh_token: currentTokens.refreshToken,
          grant_type: 'refresh_token'
        },
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        }
      );

      const { access_token, expires_in, scope } = response.data;

      // Update tokens in database
      return await this.storeTokens(userId, {
        accessToken: access_token,
        refreshToken: currentTokens.refreshToken, // Keep existing refresh token
        expiresIn: expires_in,
        scope: scope || currentTokens.scope
      });
    } catch (error) {
      console.error('Error refreshing access token:', error);
      throw new Error('Failed to refresh access token');
    }
  }

  /**
   * Get valid access token for user (refresh if needed)
   */
  async getValidAccessToken(userId: string): Promise<string | null> {
    const tokens = await this.getUserTokens(userId);
    
    if (!tokens) {
      return null;
    }

    // Check if token is expired (with 5 minute buffer)
    const now = new Date();
    const expirationBuffer = new Date(tokens.expiresAt.getTime() - 5 * 60 * 1000);
    
    if (now > expirationBuffer) {
      // Token is expired or about to expire, refresh it
      try {
        const refreshedTokens = await this.refreshAccessToken(userId);
        return refreshedTokens?.accessToken || null;
      } catch (error) {
        console.error('Failed to refresh token:', error);
        return null;
      }
    }

    return tokens.accessToken;
  }

  /**
   * Get user by Google ID
   */
  async getUser(googleId: string): Promise<User | null> {
    return new Promise((resolve, reject) => {
      this.db.get(
        'SELECT * FROM users WHERE google_id = ?',
        [googleId],
        (err, row: any) => {
          if (err) {
            reject(err);
            return;
          }
          
          if (!row) {
            resolve(null);
            return;
          }

          resolve({
            id: row.id,
            googleId: row.google_id,
            email: row.email,
            name: row.name,
            givenName: row.given_name,
            familyName: row.family_name,
            picture: row.picture,
            locale: row.locale,
            createdAt: new Date(row.created_at),
            updatedAt: new Date(row.updated_at)
          });
        }
      );
    });
  }

  /**
   * Get user tokens
   */
  async getUserTokens(userId: string): Promise<UserToken | null> {
    return new Promise((resolve, reject) => {
      this.db.get(
        'SELECT * FROM user_tokens WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
        [userId],
        (err, row: any) => {
          if (err) {
            reject(err);
            return;
          }
          
          if (!row) {
            resolve(null);
            return;
          }

          resolve({
            id: row.id,
            userId: row.user_id,
            accessToken: row.access_token,
            refreshToken: row.refresh_token,
            expiresAt: new Date(row.expires_at),
            scope: row.scope,
            createdAt: new Date(row.created_at),
            updatedAt: new Date(row.updated_at)
          });
        }
      );
    });
  }

  /**
   * Revoke user tokens
   */
  async revokeTokens(userId: string): Promise<boolean> {
    const tokens = await this.getUserTokens(userId);
    
    if (!tokens) {
      return false;
    }

    try {
      // Revoke token with Google
      await axios.post(
        'https://oauth2.googleapis.com/revoke',
        `token=${tokens.accessToken}`,
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        }
      );

      // Delete tokens from database
      return new Promise((resolve, reject) => {
        this.db.run(
          'DELETE FROM user_tokens WHERE user_id = ?',
          [userId],
          function(err) {
            if (err) {
              reject(err);
              return;
            }
            resolve(this.changes > 0);
          }
        );
      });
    } catch (error) {
      console.error('Error revoking tokens:', error);
      return false;
    }
  }

  /**
   * Store user in database
   */
  private async storeUser(userInfo: GoogleUserInfo): Promise<User> {
    return new Promise((resolve, reject) => {
      const now = new Date().toISOString();
      
      this.db.run(
        `INSERT OR REPLACE INTO users 
         (google_id, email, name, given_name, family_name, picture, locale, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 
           COALESCE((SELECT created_at FROM users WHERE google_id = ?), ?), ?)`,
        [
          userInfo.id, userInfo.email, userInfo.name, userInfo.given_name,
          userInfo.family_name, userInfo.picture, userInfo.locale,
          userInfo.id, now, now
        ],
        function(err) {
          if (err) {
            reject(err);
            return;
          }

          resolve({
            id: this.lastID,
            googleId: userInfo.id,
            email: userInfo.email,
            name: userInfo.name,
            givenName: userInfo.given_name,
            familyName: userInfo.family_name,
            picture: userInfo.picture,
            locale: userInfo.locale,
            createdAt: new Date(now),
            updatedAt: new Date(now)
          });
        }
      );
    });
  }

  /**
   * Store tokens in database
   */
  private async storeTokens(userId: string, tokenData: {
    accessToken: string;
    refreshToken?: string;
    expiresIn: number;
    scope: string;
  }): Promise<UserToken> {
    return new Promise((resolve, reject) => {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + tokenData.expiresIn * 1000);
      
      // Delete existing tokens for this user
      this.db.run('DELETE FROM user_tokens WHERE user_id = ?', [userId], (err) => {
        if (err) {
          reject(err);
          return;
        }

        // Insert new tokens
        this.db.run(
          `INSERT INTO user_tokens 
           (user_id, access_token, refresh_token, expires_at, scope, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            userId, tokenData.accessToken, tokenData.refreshToken,
            expiresAt.toISOString(), tokenData.scope,
            now.toISOString(), now.toISOString()
          ],
          function(err) {
            if (err) {
              reject(err);
              return;
            }

            resolve({
              id: this.lastID,
              userId,
              accessToken: tokenData.accessToken,
              refreshToken: tokenData.refreshToken,
              expiresAt,
              scope: tokenData.scope,
              createdAt: now,
              updatedAt: now
            });
          }
        );
      });
    });
  }

  /**
   * Validate state parameter
   */
  private validateState(state: string): boolean {
    const stateData = this.stateStore.get(state);
    
    if (!stateData) {
      return false;
    }

    // Check if state is expired (10 minutes)
    const now = Date.now();
    const maxAge = 10 * 60 * 1000; // 10 minutes
    
    return (now - stateData.timestamp) < maxAge;
  }

  /**
   * Clean up expired states
   */
  private cleanupExpiredStates(): void {
    const now = Date.now();
    const maxAge = 10 * 60 * 1000; // 10 minutes
    
    for (const [state, data] of this.stateStore.entries()) {
      if ((now - data.timestamp) > maxAge) {
        this.stateStore.delete(state);
      }
    }
  }

  /**
   * Check if service is properly configured
   */
  isConfigured(): boolean {
    return !!(this.oauthConfig.clientId && this.oauthConfig.clientSecret);
  }

  /**
   * Close database connection
   */
  close(): void {
    this.db.close((err) => {
      if (err) {
        console.error('Error closing database:', err);
      } else {
        console.log('Database connection closed');
      }
    });
  }
}

export default new AuthService();
