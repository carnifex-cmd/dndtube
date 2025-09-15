import axios, { AxiosResponse } from 'axios';
import config from '../../config/config';

// Gemini API request/response interfaces
interface GeminiContent {
  parts: Array<{
    text: string;
  }>;
}

interface GeminiGenerateContentRequest {
  contents: GeminiContent[];
  generationConfig?: {
    temperature?: number;
    topK?: number;
    topP?: number;
    maxOutputTokens?: number;
    stopSequences?: string[];
  };
  safetySettings?: Array<{
    category: string;
    threshold: string;
  }>;
}

interface GeminiCandidate {
  content: {
    parts: Array<{
      text: string;
    }>;
  };
  finishReason: string;
  index: number;
  safetyRatings?: Array<{
    category: string;
    probability: string;
  }>;
}

interface GeminiGenerateContentResponse {
  candidates: GeminiCandidate[];
  promptFeedback?: {
    safetyRatings: Array<{
      category: string;
      probability: string;
    }>;
  };
}

// Analysis payload interface
export interface GeminiAnalysisPayload {
  text: string;
  topics: string[];
}

// Analysis result interface
export interface GeminiAnalysisResult {
  relevanceScore: number;
  confidence: number;
  reasoning?: string;
  topicMatches?: string[];
  processingTime: number;
}

class GeminiProvider {
  private readonly apiKey: string;
  private readonly apiUrl: string;
  private readonly timeout: number;
  private readonly maxRetries: number;

  constructor() {
    const geminiConfig = config.getProviderConfig('gemini');
    this.apiKey = geminiConfig.apiKey;
    this.apiUrl = geminiConfig.apiUrl;
    this.timeout = geminiConfig.timeout || 30000;
    this.maxRetries = geminiConfig.maxRetries || 3;
  }

  /**
   * Analyze video content relevance using Gemini AI
   */
  async analyze(payload: GeminiAnalysisPayload): Promise<GeminiAnalysisResult> {
    const startTime = Date.now();

    if (!this.isConfigured()) {
      throw new Error('Gemini provider is not properly configured. Please set GEMINI_API_KEY.');
    }

    try {
      const prompt = this.buildAnalysisPrompt(payload);
      const response = await this.makeRequest(prompt);
      const result = this.parseResponse(response);
      
      return {
        ...result,
        processingTime: Date.now() - startTime
      };
    } catch (error) {
      console.error('Gemini analysis failed:', error);
      
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const message = error.response?.data?.error?.message || error.message;
        
        if (status === 401) {
          throw new Error('Gemini API authentication failed. Please check your API key.');
        } else if (status === 429) {
          throw new Error('Gemini API rate limit exceeded. Please try again later.');
        } else if (status === 400) {
          throw new Error(`Gemini API request error: ${message}`);
        }
      }
      
      throw new Error(`Gemini analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Build the analysis prompt for Gemini
   */
  private buildAnalysisPrompt(payload: GeminiAnalysisPayload): string {
    const { text, topics } = payload;
    
    return `
You are an AI assistant helping to analyze YouTube video content for a distraction-free YouTube application called DND-Tube.

Your task is to analyze the relevance of video content based on user interests and return a precise relevance score.

**Video Content to Analyze:**
Title/Description: "${text}"

**User's Topics of Interest:**
${topics.map(topic => `- ${topic}`).join('\n')}

**Instructions:**
1. Analyze how well the video content matches the user's topics of interest
2. Consider semantic similarity, not just exact keyword matching
3. Factor in the educational value and quality indicators
4. Consider if this content would help the user stay focused and productive
5. Avoid recommending clickbait, entertainment-only, or distracting content

**Response Format:**
Please respond with a JSON object containing:
{
  "relevanceScore": <number between 0.0 and 1.0>,
  "confidence": <number between 0.0 and 1.0>,
  "reasoning": "<brief explanation of your analysis>",
  "topicMatches": ["<matched topics from user interests>"]
}

**Scoring Guidelines:**
- 0.0-0.2: Not relevant or potentially distracting
- 0.3-0.4: Somewhat relevant but not a strong match
- 0.5-0.6: Moderately relevant, good match for interests
- 0.7-0.8: Highly relevant, strong match for interests
- 0.9-1.0: Perfectly relevant, exceptional match for interests

Respond only with the JSON object, no additional text.
`.trim();
  }

  /**
   * Make HTTP request to Gemini API
   */
  private async makeRequest(prompt: string): Promise<GeminiGenerateContentResponse> {
    const requestBody: GeminiGenerateContentRequest = {
      contents: [
        {
          parts: [
            {
              text: prompt
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1, // Low temperature for consistent, focused analysis
        topK: 40,
        topP: 0.8,
        maxOutputTokens: 1024,
        stopSequences: []
      },
      safetySettings: [
        {
          category: "HARM_CATEGORY_HARASSMENT",
          threshold: "BLOCK_MEDIUM_AND_ABOVE"
        },
        {
          category: "HARM_CATEGORY_HATE_SPEECH",
          threshold: "BLOCK_MEDIUM_AND_ABOVE"
        },
        {
          category: "HARM_CATEGORY_SEXUALLY_EXPLICIT",
          threshold: "BLOCK_MEDIUM_AND_ABOVE"
        },
        {
          category: "HARM_CATEGORY_DANGEROUS_CONTENT",
          threshold: "BLOCK_MEDIUM_AND_ABOVE"
        }
      ]
    };

    let lastError: Error | null = null;
    
    // Retry logic
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const response: AxiosResponse<GeminiGenerateContentResponse> = await axios.post(
          `${this.apiUrl}?key=${this.apiKey}`,
          requestBody,
          {
            headers: {
              'Content-Type': 'application/json'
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
   * Parse Gemini API response and extract analysis result
   */
  private parseResponse(response: GeminiGenerateContentResponse): Omit<GeminiAnalysisResult, 'processingTime'> {
    if (!response.candidates || response.candidates.length === 0) {
      throw new Error('No response candidates received from Gemini API');
    }

    const candidate = response.candidates[0];
    
    if (!candidate.content || !candidate.content.parts || candidate.content.parts.length === 0) {
      throw new Error('Invalid response structure from Gemini API');
    }

    const responseText = candidate.content.parts[0].text.trim();
    
    try {
      // Try to parse the JSON response
      const parsedResult = JSON.parse(responseText);
      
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
      console.error('Failed to parse Gemini response:', responseText);
      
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
      
      throw new Error(`Failed to parse Gemini response: ${parseError instanceof Error ? parseError.message : 'Invalid JSON'}`);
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
      name: 'gemini',
      configured: this.isConfigured(),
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
}

export default new GeminiProvider();
