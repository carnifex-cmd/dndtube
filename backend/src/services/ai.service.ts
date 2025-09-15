import config from '../config/config';
import GeminiProvider, { GeminiAnalysisPayload, GeminiAnalysisResult } from './ai-providers/gemini.provider';
import PerplexityProvider, { PerplexityAnalysisPayload, PerplexityAnalysisResult } from './ai-providers/perplexity.provider';

// Common interfaces for the AI service
export interface AnalysisPayload {
  text: string;
  topics: string[];
}

export interface AnalysisResult {
  relevanceScore: number;
  confidence: number;
  reasoning?: string;
  topicMatches?: string[];
  processingTime: number;
  provider: string;
  tokensUsed?: number;
}

export interface ProviderHealth {
  name: string;
  status: 'healthy' | 'unhealthy' | 'unavailable';
  latency?: number;
  error?: string;
  configured: boolean;
}

export interface AIServiceStatus {
  availableProviders: string[];
  defaultProvider: string | null;
  providers: ProviderHealth[];
  totalAnalysesCount: number;
  averageProcessingTime: number;
}

type ProviderName = 'gemini' | 'perplexity';

class AIService {
  private readonly providers: Map<ProviderName, any> = new Map();
  private analysisCount = 0;
  private totalProcessingTime = 0;
  private providerUsageStats = new Map<string, { count: number; totalTime: number; errors: number }>();

  constructor() {
    // Initialize providers
    this.providers.set('gemini', GeminiProvider);
    this.providers.set('perplexity', PerplexityProvider);

    // Initialize usage stats
    this.providerUsageStats.set('gemini', { count: 0, totalTime: 0, errors: 0 });
    this.providerUsageStats.set('perplexity', { count: 0, totalTime: 0, errors: 0 });
  }

  /**
   * Analyze video content relevance using the specified AI provider
   * Main method requested in the user requirements
   */
  async analyzeRelevance(
    providerName: ProviderName, 
    payload: AnalysisPayload
  ): Promise<number> {
    try {
      const result = await this.analyze(providerName, payload);
      return result.relevanceScore;
    } catch (error) {
      console.error(`Failed to analyze relevance with ${providerName}:`, error);
      throw error;
    }
  }

  /**
   * Comprehensive analysis method that returns full analysis result
   */
  async analyze(
    providerName: ProviderName, 
    payload: AnalysisPayload
  ): Promise<AnalysisResult> {
    // Validate provider
    if (!this.isValidProvider(providerName)) {
      throw new Error(`Invalid provider: ${providerName}. Available providers: ${this.getAvailableProviders().join(', ')}`);
    }

    // Check if provider is available
    if (!this.isProviderAvailable(providerName)) {
      throw new Error(`Provider ${providerName} is not available or not configured`);
    }

    // Validate payload
    this.validatePayload(payload);

    const provider = this.providers.get(providerName);
    const stats = this.providerUsageStats.get(providerName)!;
    const startTime = Date.now();

    try {
      let result: GeminiAnalysisResult | PerplexityAnalysisResult;

      // Call the appropriate provider
      if (providerName === 'gemini') {
        result = await provider.analyze(payload as GeminiAnalysisPayload);
      } else if (providerName === 'perplexity') {
        result = await provider.analyze(payload as PerplexityAnalysisPayload);
      } else {
        throw new Error(`Unsupported provider: ${providerName}`);
      }

      // Update statistics
      const processingTime = Date.now() - startTime;
      this.updateStats(providerName, processingTime, false);

      // Return standardized result
      return {
        relevanceScore: result.relevanceScore,
        confidence: result.confidence,
        reasoning: result.reasoning,
        topicMatches: result.topicMatches,
        processingTime: result.processingTime,
        provider: providerName,
        tokensUsed: 'tokensUsed' in result ? result.tokensUsed : undefined
      };
    } catch (error) {
      // Update error statistics
      this.updateStats(providerName, Date.now() - startTime, true);
      throw error;
    }
  }

  /**
   * Analyze with automatic fallback to another provider if the primary fails
   */
  async analyzeWithFallback(
    primaryProvider: ProviderName,
    payload: AnalysisPayload,
    fallbackProvider?: ProviderName
  ): Promise<AnalysisResult> {
    try {
      // Try primary provider first
      return await this.analyze(primaryProvider, payload);
    } catch (primaryError) {
      console.warn(`Primary provider ${primaryProvider} failed:`, primaryError);

      // Determine fallback provider
      const fallback = fallbackProvider || this.getAlternativeProvider(primaryProvider);
      
      if (!fallback) {
        throw new Error(`Primary provider ${primaryProvider} failed and no fallback available: ${primaryError}`);
      }

      try {
        console.log(`Attempting fallback to ${fallback} provider`);
        const result = await this.analyze(fallback, payload);
        
        // Add fallback indicator to the result
        return {
          ...result,
          reasoning: `${result.reasoning} (fallback from ${primaryProvider})`
        };
      } catch (fallbackError) {
        throw new Error(`Both primary (${primaryProvider}) and fallback (${fallback}) providers failed. Primary: ${primaryError}. Fallback: ${fallbackError}`);
      }
    }
  }

  /**
   * Analyze using the best available provider based on current performance
   */
  async analyzeWithBestProvider(payload: AnalysisPayload): Promise<AnalysisResult> {
    const bestProvider = this.getBestProvider();
    
    if (!bestProvider) {
      throw new Error('No AI providers are available');
    }

    return await this.analyzeWithFallback(bestProvider, payload);
  }

  /**
   * Batch analyze multiple payloads
   */
  async batchAnalyze(
    providerName: ProviderName,
    payloads: AnalysisPayload[]
  ): Promise<AnalysisResult[]> {
    if (payloads.length === 0) {
      return [];
    }

    // Process in parallel with concurrency limit
    const concurrencyLimit = 5;
    const results: AnalysisResult[] = [];
    
    for (let i = 0; i < payloads.length; i += concurrencyLimit) {
      const batch = payloads.slice(i, i + concurrencyLimit);
      const batchPromises = batch.map(payload => this.analyze(providerName, payload));
      
      try {
        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults);
      } catch (error) {
        console.error(`Batch analysis failed for batch starting at index ${i}:`, error);
        throw error;
      }
    }

    return results;
  }

  /**
   * Get available providers
   */
  getAvailableProviders(): ProviderName[] {
    return config.getAvailableProviders() as ProviderName[];
  }

  /**
   * Check if a provider is valid
   */
  private isValidProvider(providerName: string): providerName is ProviderName {
    return ['gemini', 'perplexity'].includes(providerName);
  }

  /**
   * Check if a provider is available and configured
   */
  isProviderAvailable(providerName: ProviderName): boolean {
    const provider = this.providers.get(providerName);
    return provider && provider.isConfigured();
  }

  /**
   * Get alternative provider for fallback
   */
  private getAlternativeProvider(excludeProvider: ProviderName): ProviderName | null {
    const available = this.getAvailableProviders().filter(p => p !== excludeProvider);
    return available.length > 0 ? available[0] : null;
  }

  /**
   * Get the best performing provider based on stats
   */
  private getBestProvider(): ProviderName | null {
    const available = this.getAvailableProviders();
    
    if (available.length === 0) {
      return null;
    }

    if (available.length === 1) {
      return available[0];
    }

    // Calculate score based on success rate and average response time
    let bestProvider: ProviderName | null = null;
    let bestScore = -1;

    for (const provider of available) {
      const stats = this.providerUsageStats.get(provider);
      if (!stats || stats.count === 0) {
        // If no stats, give it a neutral score
        if (bestScore < 0.5) {
          bestProvider = provider;
          bestScore = 0.5;
        }
        continue;
      }

      const successRate = (stats.count - stats.errors) / stats.count;
      const avgTime = stats.totalTime / stats.count;
      
      // Score based on success rate (70%) and speed (30%)
      // Lower time is better, so invert it relative to 10 seconds
      const timeScore = Math.max(0, 1 - (avgTime / 10000));
      const score = successRate * 0.7 + timeScore * 0.3;

      if (score > bestScore) {
        bestProvider = provider;
        bestScore = score;
      }
    }

    return bestProvider || available[0];
  }

  /**
   * Validate analysis payload
   */
  private validatePayload(payload: AnalysisPayload): void {
    if (!payload) {
      throw new Error('Analysis payload is required');
    }

    if (!payload.text || typeof payload.text !== 'string') {
      throw new Error('Payload must contain a valid text string');
    }

    if (!Array.isArray(payload.topics) || payload.topics.length === 0) {
      throw new Error('Payload must contain a non-empty array of topics');
    }

    if (payload.text.length > 10000) {
      throw new Error('Text content is too long (max 10,000 characters)');
    }

    if (payload.topics.length > 20) {
      throw new Error('Too many topics (max 20)');
    }
  }

  /**
   * Update provider usage statistics
   */
  private updateStats(providerName: string, processingTime: number, isError: boolean): void {
    const stats = this.providerUsageStats.get(providerName);
    if (!stats) return;

    stats.count++;
    stats.totalTime += processingTime;
    if (isError) {
      stats.errors++;
    }

    // Update global stats
    this.analysisCount++;
    this.totalProcessingTime += processingTime;
  }

  /**
   * Get service status and provider health
   */
  async getStatus(): Promise<AIServiceStatus> {
    const availableProviders = this.getAvailableProviders();
    const defaultProvider = this.getBestProvider();
    
    // Get health status for each provider
    const healthChecks = await Promise.allSettled([
      this.getProviderHealth('gemini'),
      this.getProviderHealth('perplexity')
    ]);

    const providers: ProviderHealth[] = [
      healthChecks[0].status === 'fulfilled' ? healthChecks[0].value : { name: 'gemini', status: 'unavailable', configured: false },
      healthChecks[1].status === 'fulfilled' ? healthChecks[1].value : { name: 'perplexity', status: 'unavailable', configured: false }
    ];

    return {
      availableProviders,
      defaultProvider,
      providers,
      totalAnalysesCount: this.analysisCount,
      averageProcessingTime: this.analysisCount > 0 ? this.totalProcessingTime / this.analysisCount : 0
    };
  }

  /**
   * Get health status for a specific provider
   */
  async getProviderHealth(providerName: ProviderName): Promise<ProviderHealth> {
    const provider = this.providers.get(providerName);
    
    if (!provider) {
      return {
        name: providerName,
        status: 'unavailable',
        configured: false,
        error: 'Provider not found'
      };
    }

    const configured = provider.isConfigured();
    
    if (!configured) {
      return {
        name: providerName,
        status: 'unavailable',
        configured: false,
        error: 'Provider not configured'
      };
    }

    try {
      const healthCheck = await provider.healthCheck();
      return {
        name: providerName,
        status: healthCheck.status,
        configured: true,
        latency: healthCheck.latency,
        error: healthCheck.error
      };
    } catch (error) {
      return {
        name: providerName,
        status: 'unhealthy',
        configured: true,
        error: error instanceof Error ? error.message : 'Health check failed'
      };
    }
  }

  /**
   * Get provider usage statistics
   */
  getProviderStats() {
    const stats: Record<string, any> = {};
    
    for (const [provider, data] of this.providerUsageStats.entries()) {
      stats[provider] = {
        totalRequests: data.count,
        totalErrors: data.errors,
        successRate: data.count > 0 ? ((data.count - data.errors) / data.count) : 0,
        averageResponseTime: data.count > 0 ? (data.totalTime / data.count) : 0
      };
    }

    return stats;
  }

  /**
   * Reset statistics (useful for testing or long-running services)
   */
  resetStats(): void {
    this.analysisCount = 0;
    this.totalProcessingTime = 0;
    
    for (const [provider] of this.providerUsageStats.entries()) {
      this.providerUsageStats.set(provider, { count: 0, totalTime: 0, errors: 0 });
    }
  }
}

export default new AIService();
