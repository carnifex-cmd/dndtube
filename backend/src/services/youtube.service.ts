import axios, { AxiosResponse } from 'axios';

// YouTube Data API v3 interfaces
interface YouTubeVideoSnippet {
  publishedAt: string;
  channelId: string;
  title: string;
  description: string;
  thumbnails: {
    default: { url: string; width: number; height: number };
    medium: { url: string; width: number; height: number };
    high: { url: string; width: number; height: number };
    standard?: { url: string; width: number; height: number };
    maxres?: { url: string; width: number; height: number };
  };
  channelTitle: string;
  tags?: string[];
  categoryId: string;
  liveBroadcastContent: string;
  defaultLanguage?: string;
  defaultAudioLanguage?: string;
}

interface YouTubeVideoContentDetails {
  duration: string;
  dimension: string;
  definition: string;
  caption: string;
  licensedContent: boolean;
  regionRestriction?: {
    allowed?: string[];
    blocked?: string[];
  };
}

interface YouTubeVideoStatistics {
  viewCount: string;
  likeCount: string;
  favoriteCount: string;
  commentCount: string;
}

interface YouTubeVideoItem {
  kind: string;
  etag: string;
  id: string;
  snippet?: YouTubeVideoSnippet;
  contentDetails?: YouTubeVideoContentDetails;
  statistics?: YouTubeVideoStatistics;
}

interface YouTubeSearchItem {
  kind: string;
  etag: string;
  id: {
    kind: string;
    videoId: string;
  };
  snippet: YouTubeVideoSnippet;
}

interface YouTubeApiResponse<T> {
  kind: string;
  etag: string;
  nextPageToken?: string;
  prevPageToken?: string;
  regionCode?: string;
  pageInfo: {
    totalResults: number;
    resultsPerPage: number;
  };
  items: T[];
}

// Structured metadata for frontend
export interface VideoMetadata {
  id: string;
  title: string;
  description: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  thumbnails: {
    default: string;
    medium: string;
    high: string;
    standard?: string;
    maxres?: string;
  };
  duration?: string;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  tags?: string[];
  categoryId?: string;
  isLiveBroadcast: boolean;
  relevanceScore?: number; // For DND-Tube's distraction-free algorithm
}

export interface VideoList {
  videos: VideoMetadata[];
  nextPageToken?: string;
  totalResults: number;
  resultsPerPage: number;
}

export interface ChannelMetadata {
  id: string;
  title: string;
  description: string;
  thumbnails: {
    default: string;
    medium: string;
    high: string;
  };
  subscriberCount?: number;
  videoCount?: number;
  viewCount?: number;
}

export interface PlaylistMetadata {
  id: string;
  title: string;
  description: string;
  channelId: string;
  channelTitle: string;
  thumbnails: {
    default: string;
    medium: string;
    high: string;
  };
  itemCount: number;
}

class YouTubeService {
  private readonly apiKey: string;
  private readonly baseUrl = 'https://www.googleapis.com/youtube/v3';
  private readonly maxResults = 50; // YouTube API default maximum

  constructor() {
    this.apiKey = process.env.YOUTUBE_API_KEY || '';
    if (!this.apiKey) {
      console.warn('YouTube API key not found. Set YOUTUBE_API_KEY environment variable.');
    }
  }

  /**
   * Get video metadata by video ID(s)
   */
  async getVideoMetadata(videoIds: string | string[]): Promise<VideoMetadata[]> {
    try {
      const ids = Array.isArray(videoIds) ? videoIds.join(',') : videoIds;
      
      const response: AxiosResponse<YouTubeApiResponse<YouTubeVideoItem>> = await axios.get(
        `${this.baseUrl}/videos`,
        {
          params: {
            key: this.apiKey,
            id: ids,
            part: 'snippet,contentDetails,statistics',
            maxResults: this.maxResults
          }
        }
      );

      return response.data.items.map(item => this.transformVideoItem(item));
    } catch (error) {
      console.error('Error fetching video metadata:', error);
      throw new Error('Failed to fetch video metadata');
    }
  }

  /**
   * Get user's subscriptions (requires OAuth)
   */
  async getUserSubscriptions(accessToken: string, pageToken?: string): Promise<{channels: ChannelMetadata[], nextPageToken?: string}> {
    try {
      const response = await axios.get(`${this.baseUrl}/subscriptions`, {
        params: {
          key: this.apiKey,
          part: 'snippet',
          mine: true,
          maxResults: this.maxResults,
          pageToken
        },
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      });

      const channels = response.data.items.map((item: any) => ({
        id: item.snippet.resourceId.channelId,
        title: item.snippet.title,
        description: item.snippet.description,
        thumbnails: {
          default: item.snippet.thumbnails.default?.url || '',
          medium: item.snippet.thumbnails.medium?.url || '',
          high: item.snippet.thumbnails.high?.url || ''
        }
      }));

      return {
        channels,
        nextPageToken: response.data.nextPageToken
      };
    } catch (error) {
      console.error('Error fetching user subscriptions:', error);
      throw new Error('Failed to fetch user subscriptions');
    }
  }

  /**
   * Get videos from a specific channel
   */
  async getChannelVideos(channelId: string, maxResults: number = 25, pageToken?: string): Promise<VideoList> {
    try {
      // First, search for videos from the channel
      const searchResponse: AxiosResponse<YouTubeApiResponse<YouTubeSearchItem>> = await axios.get(
        `${this.baseUrl}/search`,
        {
          params: {
            key: this.apiKey,
            channelId,
            part: 'snippet',
            type: 'video',
            order: 'date',
            maxResults: Math.min(maxResults, this.maxResults),
            pageToken
          }
        }
      );

      const videoIds = searchResponse.data.items.map(item => item.id.videoId);
      
      if (videoIds.length === 0) {
        return {
          videos: [],
          totalResults: 0,
          resultsPerPage: 0
        };
      }

      // Get detailed video information
      const videos = await this.getVideoMetadata(videoIds);

      return {
        videos,
        nextPageToken: searchResponse.data.nextPageToken,
        totalResults: searchResponse.data.pageInfo.totalResults,
        resultsPerPage: searchResponse.data.pageInfo.resultsPerPage
      };
    } catch (error) {
      console.error('Error fetching channel videos:', error);
      throw new Error('Failed to fetch channel videos');
    }
  }

  /**
   * Get user's liked videos (requires OAuth)
   */
  async getUserLikedVideos(accessToken: string, maxResults: number = 25, pageToken?: string): Promise<VideoList> {
    try {
      const response = await axios.get(`${this.baseUrl}/videos`, {
        params: {
          key: this.apiKey,
          part: 'snippet,contentDetails,statistics',
          myRating: 'like',
          maxResults: Math.min(maxResults, this.maxResults),
          pageToken
        },
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      });

      const videos = response.data.items.map((item: YouTubeVideoItem) => this.transformVideoItem(item));

      return {
        videos,
        nextPageToken: response.data.nextPageToken,
        totalResults: response.data.pageInfo.totalResults,
        resultsPerPage: response.data.pageInfo.resultsPerPage
      };
    } catch (error) {
      console.error('Error fetching liked videos:', error);
      throw new Error('Failed to fetch liked videos');
    }
  }

  /**
   * Get user's watch later playlist (requires OAuth)
   */
  async getWatchLaterVideos(accessToken: string, maxResults: number = 25, pageToken?: string): Promise<VideoList> {
    try {
      const response = await axios.get(`${this.baseUrl}/playlistItems`, {
        params: {
          key: this.apiKey,
          part: 'snippet,contentDetails',
          playlistId: 'WL', // Watch Later playlist ID
          maxResults: Math.min(maxResults, this.maxResults),
          pageToken
        },
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      });

      const videoIds = response.data.items.map((item: any) => item.contentDetails.videoId);
      const videos = videoIds.length > 0 ? await this.getVideoMetadata(videoIds) : [];

      return {
        videos,
        nextPageToken: response.data.nextPageToken,
        totalResults: response.data.pageInfo.totalResults,
        resultsPerPage: response.data.pageInfo.resultsPerPage
      };
    } catch (error) {
      console.error('Error fetching watch later videos:', error);
      throw new Error('Failed to fetch watch later videos');
    }
  }

  /**
   * Get videos from a playlist
   */
  async getPlaylistVideos(playlistId: string, maxResults: number = 25, pageToken?: string): Promise<VideoList> {
    try {
      const response = await axios.get(`${this.baseUrl}/playlistItems`, {
        params: {
          key: this.apiKey,
          part: 'snippet,contentDetails',
          playlistId,
          maxResults: Math.min(maxResults, this.maxResults),
          pageToken
        }
      });

      const videoIds = response.data.items.map((item: any) => item.contentDetails.videoId);
      const videos = videoIds.length > 0 ? await this.getVideoMetadata(videoIds) : [];

      return {
        videos,
        nextPageToken: response.data.nextPageToken,
        totalResults: response.data.pageInfo.totalResults,
        resultsPerPage: response.data.pageInfo.resultsPerPage
      };
    } catch (error) {
      console.error('Error fetching playlist videos:', error);
      throw new Error('Failed to fetch playlist videos');
    }
  }

  /**
   * Search for videos based on query
   */
  async searchVideos(query: string, maxResults: number = 25, pageToken?: string): Promise<VideoList> {
    try {
      const searchResponse: AxiosResponse<YouTubeApiResponse<YouTubeSearchItem>> = await axios.get(
        `${this.baseUrl}/search`,
        {
          params: {
            key: this.apiKey,
            q: query,
            part: 'snippet',
            type: 'video',
            order: 'relevance',
            maxResults: Math.min(maxResults, this.maxResults),
            pageToken
          }
        }
      );

      const videoIds = searchResponse.data.items.map(item => item.id.videoId);
      const videos = videoIds.length > 0 ? await this.getVideoMetadata(videoIds) : [];

      return {
        videos,
        nextPageToken: searchResponse.data.nextPageToken,
        totalResults: searchResponse.data.pageInfo.totalResults,
        resultsPerPage: searchResponse.data.pageInfo.resultsPerPage
      };
    } catch (error) {
      console.error('Error searching videos:', error);
      throw new Error('Failed to search videos');
    }
  }

  /**
   * Get trending videos for a specific region
   */
  async getTrendingVideos(regionCode: string = 'US', categoryId?: string, maxResults: number = 25): Promise<VideoList> {
    try {
      const response: AxiosResponse<YouTubeApiResponse<YouTubeVideoItem>> = await axios.get(
        `${this.baseUrl}/videos`,
        {
          params: {
            key: this.apiKey,
            part: 'snippet,contentDetails,statistics',
            chart: 'mostPopular',
            regionCode,
            categoryId,
            maxResults: Math.min(maxResults, this.maxResults)
          }
        }
      );

      const videos = response.data.items.map(item => this.transformVideoItem(item));

      return {
        videos,
        totalResults: response.data.pageInfo.totalResults,
        resultsPerPage: response.data.pageInfo.resultsPerPage
      };
    } catch (error) {
      console.error('Error fetching trending videos:', error);
      throw new Error('Failed to fetch trending videos');
    }
  }

  /**
   * Get channel metadata
   */
  async getChannelMetadata(channelId: string): Promise<ChannelMetadata> {
    try {
      const response = await axios.get(`${this.baseUrl}/channels`, {
        params: {
          key: this.apiKey,
          part: 'snippet,statistics',
          id: channelId
        }
      });

      const channel = response.data.items[0];
      if (!channel) {
        throw new Error('Channel not found');
      }

      return {
        id: channel.id,
        title: channel.snippet.title,
        description: channel.snippet.description,
        thumbnails: {
          default: channel.snippet.thumbnails.default?.url || '',
          medium: channel.snippet.thumbnails.medium?.url || '',
          high: channel.snippet.thumbnails.high?.url || ''
        },
        subscriberCount: parseInt(channel.statistics.subscriberCount || '0'),
        videoCount: parseInt(channel.statistics.videoCount || '0'),
        viewCount: parseInt(channel.statistics.viewCount || '0')
      };
    } catch (error) {
      console.error('Error fetching channel metadata:', error);
      throw new Error('Failed to fetch channel metadata');
    }
  }

  /**
   * Transform YouTube API video item to our VideoMetadata format
   */
  private transformVideoItem(item: YouTubeVideoItem): VideoMetadata {
    const snippet = item.snippet!;
    const contentDetails = item.contentDetails;
    const statistics = item.statistics;

    return {
      id: item.id,
      title: snippet.title,
      description: snippet.description,
      channelId: snippet.channelId,
      channelTitle: snippet.channelTitle,
      publishedAt: snippet.publishedAt,
      thumbnails: {
        default: snippet.thumbnails.default.url,
        medium: snippet.thumbnails.medium.url,
        high: snippet.thumbnails.high.url,
        standard: snippet.thumbnails.standard?.url,
        maxres: snippet.thumbnails.maxres?.url
      },
      duration: contentDetails?.duration,
      viewCount: statistics ? parseInt(statistics.viewCount) : undefined,
      likeCount: statistics ? parseInt(statistics.likeCount) : undefined,
      commentCount: statistics ? parseInt(statistics.commentCount) : undefined,
      tags: snippet.tags,
      categoryId: snippet.categoryId,
      isLiveBroadcast: snippet.liveBroadcastContent !== 'none'
    };
  }

  /**
   * Parse ISO 8601 duration to seconds (for DND-Tube filtering)
   */
  static parseDurationToSeconds(duration: string): number {
    const match = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return 0;
    
    const hours = parseInt(match[1] || '0');
    const minutes = parseInt(match[2] || '0');
    const seconds = parseInt(match[3] || '0');
    
    return hours * 3600 + minutes * 60 + seconds;
  }

  /**
   * Check if the API key is configured
   */
  isConfigured(): boolean {
    return !!this.apiKey;
  }
}

export default new YouTubeService();
