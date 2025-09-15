# AI Service Documentation for DND-Tube

This document explains the AI service system for analyzing YouTube video relevance in the DND-Tube project.

## Overview

The AI service provides intelligent content analysis to compute relevance scores (0.0 – 1.0) for YouTube videos based on user interests. This helps create a distraction-free YouTube experience by filtering content according to user preferences.

## Architecture

```
ai.service.ts (Main coordinator)
├── ai-providers/
│   ├── gemini.provider.ts (Google Gemini AI)
│   └── perplexity.provider.ts (Perplexity AI)
└── config/
    └── config.ts (Configuration management)
```

## Files Created

### 1. `config/config.ts`
- **Purpose**: Centralized configuration management
- **Features**: 
  - Environment variable handling
  - Provider configuration validation
  - Safe configuration logging (hides sensitive data)
  - Provider availability checking

### 2. `ai-providers/gemini.provider.ts`
- **Purpose**: Google Gemini AI integration
- **API**: Uses Gemini 1.5 Flash model via REST API
- **Features**:
  - Structured JSON response parsing
  - Retry logic with exponential backoff
  - Safety settings configuration
  - Health checking

### 3. `ai-providers/perplexity.provider.ts`
- **Purpose**: Perplexity AI integration  
- **API**: Uses chat completion API with various models
- **Features**:
  - Multiple model support
  - Token usage tracking
  - Response parsing with fallback
  - Health monitoring

### 4. `ai.service.ts`
- **Purpose**: Main service coordinator
- **Features**:
  - Dynamic provider selection
  - Automatic fallback between providers
  - Batch processing
  - Performance monitoring
  - Usage statistics

## Environment Variables

Add these to your `.env` file:

```env
# Gemini AI Configuration
GEMINI_API_KEY=your_gemini_api_key
GEMINI_ENABLED=true
GEMINI_TIMEOUT=30000

# Perplexity AI Configuration  
PERPLEXITY_API_KEY=your_perplexity_api_key
PERPLEXITY_MODEL=llama-3.1-sonar-small-128k-online
PERPLEXITY_ENABLED=true
PERPLEXITY_TIMEOUT=30000
```

## API Usage

### Primary Method (as requested)

```typescript
import AIService from './services/ai.service';

// Main method for relevance analysis
const score = await AIService.analyzeRelevance('gemini', {
  text: 'How to build React applications with TypeScript',
  topics: ['programming', 'web development', 'react']
});

console.log(score); // Returns: 0.85 (example)
```

### Full Analysis (with detailed results)

```typescript
const result = await AIService.analyze('perplexity', {
  text: 'How to build React applications with TypeScript',
  topics: ['programming', 'web development', 'react']
});

console.log(result);
// Returns:
// {
//   relevanceScore: 0.85,
//   confidence: 0.9,
//   reasoning: "Strong match for programming and web development topics...",
//   topicMatches: ["programming", "web development"],
//   processingTime: 1250,
//   provider: "perplexity",
//   tokensUsed: 245
// }
```

### Automatic Provider Selection

```typescript
// Uses the best performing provider automatically
const result = await AIService.analyzeWithBestProvider({
  text: 'Advanced machine learning techniques',
  topics: ['artificial intelligence', 'data science']
});
```

### Fallback Handling

```typescript
// Primary provider with automatic fallback
const result = await AIService.analyzeWithFallback('gemini', {
  text: 'Video content here',
  topics: ['topic1', 'topic2']
}, 'perplexity'); // Optional specific fallback
```

### Batch Processing

```typescript
const payloads = [
  { text: 'Video 1 content', topics: ['programming'] },
  { text: 'Video 2 content', topics: ['programming'] },
  { text: 'Video 3 content', topics: ['programming'] }
];

const results = await AIService.batchAnalyze('gemini', payloads);
```

## Integration Example

Here's how to integrate with the YouTube service:

```typescript
import AIService from './services/ai.service';
import YouTubeService from './services/youtube.service';

async function getRelevantVideos(userId: string, topics: string[]) {
  // Get user's subscriptions
  const accessToken = await AuthService.getValidAccessToken(userId);
  const subscriptions = await YouTubeService.getUserSubscriptions(accessToken);
  
  const relevantVideos = [];
  
  for (const subscription of subscriptions.channels) {
    // Get recent videos from channel
    const videos = await YouTubeService.getChannelVideos(subscription.id, 10);
    
    // Analyze each video's relevance
    for (const video of videos.videos) {
      try {
        const score = await AIService.analyzeRelevance('gemini', {
          text: `${video.title} ${video.description}`,
          topics: topics
        });
        
        if (score >= 0.6) { // Relevance threshold
          relevantVideos.push({
            ...video,
            relevanceScore: score
          });
        }
      } catch (error) {
        console.error(`Failed to analyze video ${video.id}:`, error);
      }
    }
  }
  
  // Sort by relevance
  return relevantVideos.sort((a, b) => b.relevanceScore - a.relevanceScore);
}
```

## Monitoring and Health

### Check Service Status

```typescript
const status = await AIService.getStatus();
console.log(status);
// Returns:
// {
//   availableProviders: ["gemini", "perplexity"],
//   defaultProvider: "gemini",
//   providers: [
//     { name: "gemini", status: "healthy", latency: 1200, configured: true },
//     { name: "perplexity", status: "healthy", latency: 800, configured: true }
//   ],
//   totalAnalysesCount: 150,
//   averageProcessingTime: 1100
// }
```

### Provider Health Check

```typescript
const health = await AIService.getProviderHealth('gemini');
console.log(health);
// Returns:
// {
//   name: "gemini",
//   status: "healthy",
//   latency: 1200,
//   configured: true
// }
```

### Usage Statistics

```typescript
const stats = AIService.getProviderStats();
console.log(stats);
// Returns:
// {
//   gemini: {
//     totalRequests: 75,
//     totalErrors: 2,
//     successRate: 0.973,
//     averageResponseTime: 1150
//   },
//   perplexity: {
//     totalRequests: 75,
//     totalErrors: 1,
//     successRate: 0.987,
//     averageResponseTime: 950
//   }
// }
```

## API Keys Setup

### Gemini API Key
1. Go to [Google AI Studio](https://makersuite.google.com/app/apikey)
2. Create a new API key
3. Add it to your `.env` file as `GEMINI_API_KEY`

### Perplexity API Key
1. Go to [Perplexity AI](https://www.perplexity.ai/)
2. Sign up for an account
3. Navigate to API settings
4. Generate an API key
5. Add it to your `.env` file as `PERPLEXITY_API_KEY`

## Scoring Guidelines

The AI providers use these scoring guidelines:

- **0.0-0.2**: Not relevant or potentially distracting
- **0.3-0.4**: Somewhat relevant but not a strong match
- **0.5-0.6**: Moderately relevant, good match for interests
- **0.7-0.8**: Highly relevant, strong match for interests  
- **0.9-1.0**: Perfectly relevant, exceptional match for interests

## Error Handling

The service includes comprehensive error handling:

```typescript
try {
  const score = await AIService.analyzeRelevance('gemini', payload);
} catch (error) {
  if (error.message.includes('not configured')) {
    // Handle configuration errors
  } else if (error.message.includes('rate limit')) {
    // Handle rate limiting
  } else if (error.message.includes('authentication')) {
    // Handle auth errors
  } else {
    // Handle general errors
  }
}
```

## Performance Considerations

1. **Caching**: Consider implementing caching for repeated analyses
2. **Rate Limiting**: Both providers have rate limits - implement queuing if needed
3. **Batch Processing**: Use batch analysis for multiple videos
4. **Provider Selection**: The service automatically selects the best performing provider
5. **Timeouts**: Configured with reasonable timeouts to prevent hanging requests

## Production Deployment

1. **Environment Variables**: Ensure all required env vars are set
2. **Monitoring**: Set up monitoring for the health check endpoints
3. **Logging**: Enable detailed logging for debugging
4. **Rate Limits**: Implement application-level rate limiting
5. **Scaling**: Consider provider quotas when scaling up

## Troubleshooting

### Common Issues

1. **"Provider not configured" errors:**
   - Check that API keys are properly set in environment variables
   - Verify the keys are valid and have appropriate permissions

2. **"Rate limit exceeded" errors:**
   - Implement exponential backoff (already included)
   - Consider upgrading API quotas
   - Use batch processing to reduce request frequency

3. **"Invalid JSON response" errors:**
   - The service includes fallback parsing
   - Check provider API documentation for changes
   - Enable debug logging to see raw responses

4. **High latency:**
   - Check network connectivity
   - Consider switching providers
   - Use the automatic provider selection feature

For additional support, check the provider documentation or project issues.
