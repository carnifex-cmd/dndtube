// Configuration file for DND-Tube backend services
// Environment variables should be defined in .env file

export interface AIProviderConfig {
  apiKey: string;
  apiUrl: string;
  enabled: boolean;
  timeout?: number;
  maxRetries?: number;
}

export interface DatabaseConfig {
  url: string;
  maxConnections?: number;
}

export interface ServerConfig {
  port: number;
  env: string;
  corsOrigin?: string[];
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface YouTubeConfig {
  apiKey: string;
  baseUrl: string;
  maxResults: number;
}

class Config {
  // Server Configuration
  public readonly server: ServerConfig = {
    port: parseInt(process.env.PORT || '3000'),
    env: process.env.NODE_ENV || 'development',
    corsOrigin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : ['http://localhost:3001']
  };

  // Database Configuration
  public readonly database: DatabaseConfig = {
    url: process.env.DATABASE_URL || './database.sqlite',
    maxConnections: parseInt(process.env.DB_MAX_CONNECTIONS || '10')
  };

  // Google OAuth Configuration
  public readonly googleOAuth: GoogleOAuthConfig = {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/auth/callback'
  };

  // YouTube API Configuration
  public readonly youtube: YouTubeConfig = {
    apiKey: process.env.YOUTUBE_API_KEY || '',
    baseUrl: 'https://www.googleapis.com/youtube/v3',
    maxResults: parseInt(process.env.YOUTUBE_MAX_RESULTS || '50')
  };

  // Gemini AI Provider Configuration
  public readonly gemini: AIProviderConfig = {
    apiKey: process.env.GEMINI_API_KEY || '',
    apiUrl: process.env.GEMINI_API_URL || 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent',
    enabled: process.env.GEMINI_ENABLED === 'true' || !process.env.GEMINI_ENABLED,
    timeout: parseInt(process.env.GEMINI_TIMEOUT || '30000'),
    maxRetries: parseInt(process.env.GEMINI_MAX_RETRIES || '3')
  };

  // Perplexity AI Provider Configuration
  public readonly perplexity: AIProviderConfig = {
    apiKey: process.env.PERPLEXITY_API_KEY || '',
    apiUrl: process.env.PERPLEXITY_API_URL || 'https://api.perplexity.ai/chat/completions',
    enabled: process.env.PERPLEXITY_ENABLED === 'true' || !process.env.PERPLEXITY_ENABLED,
    timeout: parseInt(process.env.PERPLEXITY_TIMEOUT || '30000'),
    maxRetries: parseInt(process.env.PERPLEXITY_MAX_RETRIES || '3')
  };

  /**
   * Check if all required environment variables are set
   */
  public validateConfiguration(): { isValid: boolean; missingVars: string[]; warnings: string[] } {
    const missingVars: string[] = [];
    const warnings: string[] = [];

    // Check critical variables
    if (!this.googleOAuth.clientId) missingVars.push('GOOGLE_CLIENT_ID');
    if (!this.googleOAuth.clientSecret) missingVars.push('GOOGLE_CLIENT_SECRET');
    if (!this.youtube.apiKey) missingVars.push('YOUTUBE_API_KEY');

    // Check AI provider variables (at least one should be configured)
    const hasGemini = !!this.gemini.apiKey;
    const hasPerplexity = !!this.perplexity.apiKey;

    if (!hasGemini && !hasPerplexity) {
      warnings.push('No AI providers configured. Set GEMINI_API_KEY or PERPLEXITY_API_KEY');
    }

    if (!hasGemini) {
      warnings.push('Gemini AI provider not configured (GEMINI_API_KEY missing)');
    }

    if (!hasPerplexity) {
      warnings.push('Perplexity AI provider not configured (PERPLEXITY_API_KEY missing)');
    }

    return {
      isValid: missingVars.length === 0,
      missingVars,
      warnings
    };
  }

  /**
   * Get available AI providers
   */
  public getAvailableProviders(): string[] {
    const providers: string[] = [];
    
    if (this.gemini.apiKey && this.gemini.enabled) {
      providers.push('gemini');
    }
    
    if (this.perplexity.apiKey && this.perplexity.enabled) {
      providers.push('perplexity');
    }
    
    return providers;
  }

  /**
   * Get AI provider configuration by name
   */
  public getProviderConfig(providerName: 'gemini' | 'perplexity'): AIProviderConfig {
    switch (providerName) {
      case 'gemini':
        return this.gemini;
      case 'perplexity':
        return this.perplexity;
      default:
        throw new Error(`Unknown AI provider: ${providerName}`);
    }
  }

  /**
   * Check if the application is in development mode
   */
  public isDevelopment(): boolean {
    return this.server.env === 'development';
  }

  /**
   * Check if the application is in production mode
   */
  public isProduction(): boolean {
    return this.server.env === 'production';
  }

  /**
   * Get a safe configuration object for logging (without sensitive data)
   */
  public getSafeConfig() {
    return {
      server: this.server,
      database: {
        url: this.database.url.includes('sqlite') ? 'SQLite Database' : 'External Database',
        maxConnections: this.database.maxConnections
      },
      youtube: {
        apiKey: this.youtube.apiKey ? '***configured***' : 'not configured',
        baseUrl: this.youtube.baseUrl,
        maxResults: this.youtube.maxResults
      },
      googleOAuth: {
        clientId: this.googleOAuth.clientId ? '***configured***' : 'not configured',
        clientSecret: this.googleOAuth.clientSecret ? '***configured***' : 'not configured',
        redirectUri: this.googleOAuth.redirectUri
      },
      aiProviders: {
        gemini: {
          apiKey: this.gemini.apiKey ? '***configured***' : 'not configured',
          enabled: this.gemini.enabled,
          timeout: this.gemini.timeout
        },
        perplexity: {
          apiKey: this.perplexity.apiKey ? '***configured***' : 'not configured',
          enabled: this.perplexity.enabled,
          timeout: this.perplexity.timeout
        }
      },
      availableProviders: this.getAvailableProviders()
    };
  }
}

// Export singleton instance
export default new Config();
