const logger = require('../utils/logger');
const axios = require('axios');
const fs = require('fs').promises;
const path = require('path');
const { spawn } = require('child_process');

class AudioProcessingService {
  constructor() {
    this.tempDir = path.join(process.cwd(), 'temp', 'audio-processing');
    this.supportedFormats = ['wav', 'mp3', 'ogg', 'flac', 'm4a'];
    this.maxFileSizeMB = 50;
    this.maxDurationSeconds = parseInt(process.env.MAX_AUDIO_DURATION) || 30;
    
    this.processingStats = {
      totalProcessed: 0,
      successfulProcessing: 0,
      failedProcessing: 0,
      averageProcessingTime: 0,
      noiseReductionUsed: 0,
      volumeNormalizationUsed: 0
    };

    this.ensureTempDirectory();
  }

  async ensureTempDirectory() {
    try {
      await fs.mkdir(this.tempDir, { recursive: true });
    } catch (error) {
      logger.error('Error creating audio processing temp directory:', error);
    }
  }

  async preprocessAudio(audioUrl, options = {}) {
    const startTime = Date.now();
    this.processingStats.totalProcessed++;

    try {
      logger.info('Starting audio preprocessing', { audioUrl, options });

      // Step 1: Download and validate audio
      const audioFile = await this.downloadAudio(audioUrl);
      
      // Step 2: Analyze audio quality
      const audioAnalysis = await this.analyzeAudio(audioFile);
      
      // Step 3: Determine processing needs
      const processingPlan = this.createProcessingPlan(audioAnalysis, options);
      
      // Step 4: Apply audio processing
      let processedFile = audioFile;
      if (processingPlan.needsProcessing) {
        processedFile = await this.applyAudioProcessing(audioFile, processingPlan);
      }

      // Step 5: Generate final output
      const result = {
        originalUrl: audioUrl,
        processedFile,
        analysis: audioAnalysis,
        processingApplied: processingPlan.operations,
        qualityImprovement: this.calculateQualityImprovement(audioAnalysis, processingPlan),
        processingTime: Date.now() - startTime,
        metadata: {
          originalSize: audioAnalysis.fileSize,
          processedSize: await this.getFileSize(processedFile),
          durationSeconds: audioAnalysis.duration,
          timestamp: new Date().toISOString()
        }
      };

      this.processingStats.successfulProcessing++;
      this.updateAverageProcessingTime(result.processingTime);

      logger.info('Audio preprocessing completed', {
        processingTime: result.processingTime,
        qualityImprovement: result.qualityImprovement,
        operationsApplied: processingPlan.operations.length
      });

      return result;

    } catch (error) {
      this.processingStats.failedProcessing++;
      logger.error('Error in audio preprocessing:', error);
      
      return {
        originalUrl: audioUrl,
        error: error.message,
        processingTime: Date.now() - startTime,
        processed: false
      };
    }
  }

  async downloadAudio(audioUrl) {
    try {
      const response = await axios({
        method: 'GET',
        url: audioUrl,
        responseType: 'stream',
        timeout: 30000,
        maxContentLength: this.maxFileSizeMB * 1024 * 1024
      });

      const filename = `${Date.now()}_${Math.random().toString(36).substring(7)}.audio`;
      const filepath = path.join(this.tempDir, filename);
      
      const writer = require('fs').createWriteStream(filepath);
      response.data.pipe(writer);

      return new Promise((resolve, reject) => {
        writer.on('finish', () => resolve(filepath));
        writer.on('error', reject);
      });

    } catch (error) {
      logger.error('Error downloading audio file:', error);
      throw new Error(`Failed to download audio: ${error.message}`);
    }
  }

  async analyzeAudio(audioFile) {
    try {
      const stats = await fs.stat(audioFile);
      
      // Use ffprobe to analyze audio properties
      const audioInfo = await this.getAudioInfo(audioFile);
      
      const analysis = {
        fileSize: stats.size,
        duration: audioInfo.duration,
        format: audioInfo.format,
        codec: audioInfo.codec,
        sampleRate: audioInfo.sampleRate,
        bitRate: audioInfo.bitRate,
        channels: audioInfo.channels,
        quality: this.assessAudioQuality(audioInfo),
        issues: this.identifyAudioIssues(audioInfo),
        timestamp: new Date().toISOString()
      };

      logger.debug('Audio analysis completed', analysis);
      return analysis;

    } catch (error) {
      logger.error('Error analyzing audio:', error);
      
      // Return basic analysis
      const stats = await fs.stat(audioFile);
      return {
        fileSize: stats.size,
        duration: null,
        format: 'unknown',
        quality: 'unknown',
        issues: ['analysis_failed'],
        error: error.message
      };
    }
  }

  async getAudioInfo(audioFile) {
    return new Promise((resolve, reject) => {
      const ffprobe = spawn('ffprobe', [
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        audioFile
      ]);

      let output = '';
      ffprobe.stdout.on('data', (data) => {
        output += data.toString();
      });

      ffprobe.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`ffprobe failed with code ${code}`));
          return;
        }

        try {
          const info = JSON.parse(output);
          const audioStream = info.streams.find(stream => stream.codec_type === 'audio');
          
          if (!audioStream) {
            reject(new Error('No audio stream found'));
            return;
          }

          resolve({
            duration: parseFloat(info.format.duration || 0),
            format: info.format.format_name,
            codec: audioStream.codec_name,
            sampleRate: parseInt(audioStream.sample_rate || 0),
            bitRate: parseInt(audioStream.bit_rate || info.format.bit_rate || 0),
            channels: parseInt(audioStream.channels || 1)
          });

        } catch (error) {
          reject(error);
        }
      });

      ffprobe.on('error', reject);
    });
  }

  assessAudioQuality(audioInfo) {
    let score = 100;
    const issues = [];

    // Sample rate assessment
    if (audioInfo.sampleRate < 8000) {
      score -= 30;
      issues.push('very_low_sample_rate');
    } else if (audioInfo.sampleRate < 16000) {
      score -= 15;
      issues.push('low_sample_rate');
    }

    // Bit rate assessment
    if (audioInfo.bitRate < 32000) {
      score -= 25;
      issues.push('low_bitrate');
    } else if (audioInfo.bitRate < 64000) {
      score -= 10;
      issues.push('moderate_bitrate');
    }

    // Duration assessment
    if (audioInfo.duration > this.maxDurationSeconds) {
      score -= 20;
      issues.push('too_long');
    } else if (audioInfo.duration < 0.5) {
      score -= 15;
      issues.push('too_short');
    }

    // Channels assessment
    if (audioInfo.channels > 2) {
      score -= 5;
      issues.push('multi_channel');
    }

    let quality = 'excellent';
    if (score < 60) quality = 'poor';
    else if (score < 75) quality = 'fair';
    else if (score < 90) quality = 'good';

    return {
      score: Math.max(0, score),
      level: quality,
      issues
    };
  }

  identifyAudioIssues(audioInfo) {
    const issues = [];

    // Phone call optimization issues
    if (audioInfo.sampleRate > 16000) {
      issues.push('oversample_for_phone');
    }

    if (audioInfo.channels > 1) {
      issues.push('stereo_unnecessary');
    }

    if (audioInfo.bitRate > 128000) {
      issues.push('high_bitrate_unnecessary');
    }

    // Quality issues
    if (audioInfo.sampleRate < 8000) {
      issues.push('poor_quality');
    }

    if (audioInfo.duration > this.maxDurationSeconds) {
      issues.push('too_long');
    }

    return issues;
  }

  createProcessingPlan(analysis, options = {}) {
    const operations = [];
    let needsProcessing = false;

    // Volume normalization
    if (options.normalizeVolume !== false) {
      operations.push({
        type: 'volume_normalize',
        params: { target: '-16dB', method: 'peak' }
      });
      needsProcessing = true;
    }

    // Noise reduction
    if (options.noiseReduction !== false && this.shouldApplyNoiseReduction(analysis)) {
      operations.push({
        type: 'noise_reduction',
        params: { strength: options.noiseReductionStrength || 'medium' }
      });
      needsProcessing = true;
    }

    // Format optimization for phone calls
    if (options.optimizeForPhone !== false) {
      operations.push({
        type: 'phone_optimize',
        params: {
          sampleRate: 16000,
          channels: 1,
          codec: 'pcm_s16le'
        }
      });
      needsProcessing = true;
    }

    // High-pass filter to remove low-frequency noise
    if (options.highPassFilter !== false) {
      operations.push({
        type: 'high_pass_filter',
        params: { frequency: 80 }
      });
      needsProcessing = true;
    }

    // Duration trimming
    if (analysis.duration > this.maxDurationSeconds) {
      operations.push({
        type: 'trim',
        params: { duration: this.maxDurationSeconds }
      });
      needsProcessing = true;
    }

    return {
      needsProcessing,
      operations,
      estimatedTime: operations.length * 2000, // Rough estimate
      reasoning: this.explainProcessingPlan(operations, analysis)
    };
  }

  shouldApplyNoiseReduction(analysis) {
    // Apply noise reduction if quality is poor or there are quality issues
    return analysis.quality.score < 75 || 
           analysis.quality.issues.includes('poor_quality') ||
           analysis.issues.includes('poor_quality');
  }

  async applyAudioProcessing(inputFile, processingPlan) {
    try {
      const outputFile = path.join(
        this.tempDir, 
        `processed_${Date.now()}_${Math.random().toString(36).substring(7)}.wav`
      );

      const ffmpegArgs = ['-i', inputFile];

      // Build ffmpeg filter chain
      const filters = [];

      for (const operation of processingPlan.operations) {
        switch (operation.type) {
          case 'volume_normalize':
            filters.push('dynaudnorm=p=0.9:s=5');
            this.processingStats.volumeNormalizationUsed++;
            break;

          case 'noise_reduction':
            // Simple noise gate - in production, you might use more sophisticated algorithms
            filters.push('afftdn=nr=10:nf=-40');
            this.processingStats.noiseReductionUsed++;
            break;

          case 'high_pass_filter':
            filters.push(`highpass=f=${operation.params.frequency}`);
            break;

          case 'phone_optimize':
            ffmpegArgs.push('-ar', operation.params.sampleRate.toString());
            ffmpegArgs.push('-ac', operation.params.channels.toString());
            break;

          case 'trim':
            ffmpegArgs.push('-t', operation.params.duration.toString());
            break;
        }
      }

      // Add filters if any
      if (filters.length > 0) {
        ffmpegArgs.push('-af', filters.join(','));
      }

      ffmpegArgs.push('-y', outputFile);

      // Execute ffmpeg
      await this.runFFmpeg(ffmpegArgs);

      logger.info('Audio processing completed', {
        inputFile: path.basename(inputFile),
        outputFile: path.basename(outputFile),
        operations: processingPlan.operations.length
      });

      return outputFile;

    } catch (error) {
      logger.error('Error applying audio processing:', error);
      throw error;
    }
  }

  runFFmpeg(args) {
    return new Promise((resolve, reject) => {
      const ffmpeg = spawn('ffmpeg', args);

      let stderr = '';
      ffmpeg.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      ffmpeg.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(`FFmpeg failed with code ${code}: ${stderr}`));
        } else {
          resolve();
        }
      });

      ffmpeg.on('error', (error) => {
        reject(new Error(`Failed to start FFmpeg: ${error.message}`));
      });
    });
  }

  calculateQualityImprovement(analysis, processingPlan) {
    let improvement = 0;

    for (const operation of processingPlan.operations) {
      switch (operation.type) {
        case 'volume_normalize':
          improvement += 10;
          break;
        case 'noise_reduction':
          improvement += 15;
          break;
        case 'high_pass_filter':
          improvement += 5;
          break;
        case 'phone_optimize':
          improvement += 8;
          break;
      }
    }

    return Math.min(improvement, 40); // Cap at 40% improvement
  }

  explainProcessingPlan(operations, analysis) {
    const explanations = [];

    for (const operation of operations) {
      switch (operation.type) {
        case 'volume_normalize':
          explanations.push('Normalizing volume levels for consistent audio');
          break;
        case 'noise_reduction':
          explanations.push('Reducing background noise and artifacts');
          break;
        case 'high_pass_filter':
          explanations.push('Removing low-frequency noise');
          break;
        case 'phone_optimize':
          explanations.push('Optimizing for phone call quality');
          break;
        case 'trim':
          explanations.push('Trimming audio to acceptable duration');
          break;
      }
    }

    return explanations;
  }

  async enhanceForSpeechRecognition(audioFile, options = {}) {
    try {
      logger.info('Enhancing audio for speech recognition', { audioFile });

      const enhancedOptions = {
        normalizeVolume: true,
        noiseReduction: true,
        noiseReductionStrength: 'high',
        optimizeForPhone: true,
        highPassFilter: true,
        ...options
      };

      return await this.preprocessAudio(audioFile, enhancedOptions);

    } catch (error) {
      logger.error('Error enhancing audio for speech recognition:', error);
      throw error;
    }
  }

  async getFileSize(filepath) {
    try {
      const stats = await fs.stat(filepath);
      return stats.size;
    } catch (error) {
      return 0;
    }
  }

  updateAverageProcessingTime(processingTime) {
    const totalProcessed = this.processingStats.totalProcessed;
    const currentAverage = this.processingStats.averageProcessingTime;
    
    this.processingStats.averageProcessingTime = 
      ((currentAverage * (totalProcessed - 1)) + processingTime) / totalProcessed;
  }

  getProcessingStats() {
    return {
      ...this.processingStats,
      successRate: this.processingStats.totalProcessed > 0 
        ? (this.processingStats.successfulProcessing / this.processingStats.totalProcessed) * 100 
        : 0,
      timestamp: new Date().toISOString()
    };
  }

  async cleanup(olderThanHours = 1) {
    try {
      const files = await fs.readdir(this.tempDir);
      const now = Date.now();
      const maxAge = olderThanHours * 60 * 60 * 1000;

      let deletedCount = 0;

      for (const file of files) {
        const filePath = path.join(this.tempDir, file);
        const stats = await fs.stat(filePath);
        
        if (now - stats.mtime.getTime() > maxAge) {
          await fs.unlink(filePath);
          deletedCount++;
        }
      }

      if (deletedCount > 0) {
        logger.info(`Cleaned up ${deletedCount} temporary audio files`);
      }

    } catch (error) {
      logger.error('Error cleaning up temporary audio files:', error);
    }
  }

  resetStats() {
    this.processingStats = {
      totalProcessed: 0,
      successfulProcessing: 0,
      failedProcessing: 0,
      averageProcessingTime: 0,
      noiseReductionUsed: 0,
      volumeNormalizationUsed: 0
    };
    logger.info('Audio processing stats reset');
  }
}

module.exports = new AudioProcessingService();