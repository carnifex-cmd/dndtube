import axios, { AxiosResponse } from 'axios';
import config from '../../config/config';

// Perplexity API request/response interfaces
interface PerplexityMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface PerplexityChatCompletionRequest {
  model: string;
  messages: PerplexityMessage[];
  max_tokens?: number;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  stream?: boolean;
  presence_penalty?: number;
  frequency_penalty?: number;
}

interface PerplexityChoice {
  index: number;
  finish_reason: string;
  message: {
    role: string;
    content: string;
  };
  delta?: {
    role?: string;
    content?: string;
  };
}

interface PerplexityUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

interface PerplexityChatCompletionResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: PerplexityChoice[];
  usage: PerplexityUsage;
}

// Analysis payload interface
export interface PerplexityAnalysisPayload {
  text: string;
  topics: string[];
}

// Analysis result interface
export interface PerplexityAnalysisResult {
  relevanceScore: number;
  confidence: number;
  reasoning?: string;
  topicMatches?: string[];
  processingTime: number;
  tokensUsed?: number;
}

class PerplexityProvider {
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly model: string;

  constructor() {
    const perplexityConfig = config.getProviderConfig('perplexity');
    this.apiKey = perplexityConfig.apiKey;
    this.apiUrl = perplexityConfig.apiUrl;
    this.timeout = perplexityConfig.timeout || 30000;
    this.maxRetries = perplexityConfig.maxRetries || 3;
    this.model = process.env.PERPLEXITY_MODEL || 'llama-3.1-sonar-small-128k-online';
  }

  /**
   * Analyze video content relevance using Perplexity AI
   */
  async analyze(payload: PerplexityAnalysisPayload): Promise<PerplexityAnalysisResult> {
    const startTime = Date.now();

    if (!this.isConfigured()) {
      throw new Error('Perplexity provider is not properly configured. Please set PERPLEXITY_API_KEY.');
    }

    try {
      const messages = this.buildAnalysisMessages(payload);
      const response = await this.makeRequest(messages);
      const result = this.parseResponse(response);
      
      return {
        ...result,
        processingTime: Date.now() - startTime,
        tokensUsed: response.usage?.total_tokens
      };
    } catch (error) {
      console.error('Perplexity analysis failed:', error);
      
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const message = error.response?.data?.error?.message || error.response?.data?.message || error.message;
        
        if (status === 401) {
          throw new Error('Perplexity API authentication failed. Please check your API key.');
        } else if (status === 429) {
          throw new Error('Perplexity API rate limit exceeded. Please try again later.');
        } else if (status === 400) {
          throw new Error(`Perplexity API request error: ${message}`);
        } else if (status === 503) {
          throw new Error('Perplexity API service temporarily unavailable. Please try again later.');
        }
      }
      
      throw new Error(`Perplexity analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Build the analysis messages for Perplexity chat completion
   */
  private buildAnalysisMessages(payload: PerplexityAnalysisPayload): PerplexityMessage[] {
    const { text, topics } = payload;
    
    const systemPrompt = `
You are an AI assistant helping to analyze YouTube video content for a distraction-free YouTube application called DND-Tube.

Your task is to analyze the relevance of video content based on user interests and return a precise relevance score.

Guidelines:
1. Analyze how well the video content matches the user's topics of interest
2. Consider semantic similarity, not just exact keyword matching
3. Factor in educational value and quality indicators
4. Consider if this content would help the user stay focused and productive
5. Avoid recommending clickbait, entertainment-only, or distracting content
6. Respond ONLY with a JSON object in the exact format specified

Scoring Guidelines:
- 0.0-0.2: Not relevant or potentially distracting
- 0.3-0.4: Somewhat relevant but not a strong match
- 0.5-0.6: Moderately relevant, good match for interests
- 0.7-0.8: Highly relevant, strong match for interests
- 0.9-1.0: Perfectly relevant, exceptional match for interests
`.trim();

    const userPrompt = `
**Video Content to Analyze:**
Title/Description: "${text}"

**User's Topics of Interest:**
${topics.map(topic => `- ${topic}`).join('\n')}

**Response Format Required:**
{
  "relevanceScore": <number between 0.0 and 1.0>,
  "confidence": <number between 0.0 and 1.0>,
  "reasoning": "<brief explanation of your analysis>",
  "topicMatches": ["<matched topics from user interests>"]
}

Respond ONLY with the JSON object, no additional text or formatting.
`.trim();

    return [
      {
        role: 'system',
        content: systemPrompt
      },
      {
        role: 'user',
        content: userPrompt
      }
    ];
  }

  /**
   * Make HTTP request to Perplexity API
   */
  private async makeRequest(messages: PerplexityMessage[]): Promise<PerplexityChatCompletionResponse> {
    const requestBody: PerplexityChatCompletionRequest = {
      model: this.model,
      messages: messages,
      max_tokens: 512,
      temperature: 0.1, // Low temperature for consistent, focused analysis
      top_p: 0.8,
      top_k: 40,
      stream: false,
      presence_penalty: 0,
      frequency_penalty: 0
    };

    let lastError: Error | null = null;
    
    // Retry logic
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const response: AxiosResponse<PerplexityChatCompletionResponse> = await axios.post(
          this.apiUrl,
          requestBody,
          {
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${this.apiKey}`
            },
            timeout: this.timeout
          }
        );

        return response.data;
      } catch (error) {
        lastError = error as Error;
        
        if (attempt === this.maxRetries) {
          throw lastError;
        }
        
        // Wait before retrying (exponential backoff)
        const waitTime = Math.pow(2, attempt - 1) * 1000;
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
    }

    throw lastError || new Error('Max retries exceeded');
  }

  /**
   * Parse Perplexity API response and extract analysis result
   */
  private parseResponse(response: PerplexityChatCompletionResponse): Omit<PerplexityAnalysisResult, 'processingTime' | 'tokensUsed'> {
    if (!response.choices || response.choices.length === 0) {
      throw new Error('No response choices received from Perplexity API');
    }

    const choice = response.choices[0];
    
    if (!choice.message || !choice.message.content) {
      throw new Error('Invalid response structure from Perplexity API');
    }

    const responseText = choice.message.content.trim();
    
    try {
      // Clean up the response text (remove any markdown formatting or extra text)
      let cleanedText = responseText;
      
      // Extract JSON from response if it's wrapped in code blocks or other text
      const jsonMatch = cleanedText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        cleanedText = jsonMatch[0];
      }
      
      // Try to parse the JSON response
      const parsedResult = JSON.parse(cleanedText);
      
      // Validate the response structure
      if (typeof parsedResult.relevanceScore !== 'number') {
        throw new Error('Invalid relevanceScore in response');
      }
      
      if (parsedResult.relevanceScore < 0 || parsedResult.relevanceScore > 1) {
        throw new Error('relevanceScore must be between 0 and 1');
      }
      
      return {
        relevanceScore: Math.max(0, Math.min(1, parsedResult.relevanceScore)),
        confidence: Math.max(0, Math.min(1, parsedResult.confidence || 0.5)),
        reasoning: parsedResult.reasoning || 'No reasoning provided',
        topicMatches: Array.isArray(parsedResult.topicMatches) ? parsedResult.topicMatches : []
      };
    } catch (parseError) {
      console.error('Failed to parse Perplexity response:', responseText);
      
      // Fallback: try to extract a number from the response
      const scoreMatch = responseText.match(/(?:score|relevance)[^0-9]*([0-9]*\.?[0-9]+)/i);
      if (scoreMatch) {
        const score = parseFloat(scoreMatch[1]);
        if (score >= 0 && score <= 1) {
          return {
            relevanceScore: score,
            confidence: 0.3, // Low confidence for fallback parsing
            reasoning: 'Extracted from unstructured response',
            topicMatches: []
          };
        }
      }
      
      throw new Error(`Failed to parse Perplexity response: ${parseError instanceof Error ? parseError.message : 'Invalid JSON'}`);
    }
  }

  /**
   * Check if the provider is properly configured
   */
  isConfigured(): boolean {
    return !!(this.apiKey && this.apiUrl);
  }

  /**
   * Get provider information
   */
  getProviderInfo() {
    return {
      name: 'perplexity',
      configured: this.isConfigured(),
      model: this.model,
      apiUrl: this.apiUrl,
      timeout: this.timeout,
      maxRetries: this.maxRetries
    };
  }

  /**
   * Health check for the provider
   */
  async healthCheck(): Promise<{ status: 'healthy' | 'unhealthy'; latency?: number; error?: string }> {
    if (!this.isConfigured()) {
      return {
        status: 'unhealthy',
        error: 'Provider not configured'
      };
    }

    const startTime = Date.now();
    
    try {
      // Make a simple test request
      await this.analyze({
        text: 'Test video about programming',
        topics: ['programming', 'technology']
      });
      
      return {
        status: 'healthy',
        latency: Date.now() - startTime
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Get available models for this provider
   */
  getAvailableModels(): string[] {
    return [
      'llama-3.1-sonar-small-128k-online',
      'llama-3.1-sonar-large-128k-online',
      'llama-3.1-sonar-huge-128k-online',
      'llama-3.1-8b-instruct',
      'llama-3.1-70b-instruct',
      'mixtral-8x7b-instruct',
      'codellama-34b-instruct'
    ];
  }

  /**
   * Update the model being used
   */
  setModel(model: string): void {
    if (!this.getAvailableModels().includes(model)) {
      throw new Error(`Invalid model: ${model}. Available models: ${this.getAvailableModels().join(', ')}`);
    }
    // Note: In a real implementation, you might want to update the config or create a new instance
    console.warn('Model change requested but not implemented in current design');
  }
}

export default new PerplexityProvider();
