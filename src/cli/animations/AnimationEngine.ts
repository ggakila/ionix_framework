import { PixelArt } from './PixelArt';
import { colors } from './ColorTheme';

export interface AnimationFrame {
  content: string[];
  duration: number;
}

export interface Animation {
  frames: AnimationFrame[];
  loop: boolean;
  fps: number;
}

export interface TerminalCapabilities {
  supportsColor: boolean;
  supportsUnicode: boolean;
  width: number;
  height: number;
}

export class AnimationEngine {
  private currentAnimations: Map<string, NodeJS.Timeout> = new Map();
  private capabilities: TerminalCapabilities;

  constructor() {
    this.capabilities = this.detectTerminalCapabilities();
  }

  detectTerminalCapabilities(): TerminalCapabilities {
    return {
      supportsColor: process.stdout.isTTY && process.env.COLORTERM !== 'dumb',
      supportsUnicode: process.env.LANG?.includes('UTF-8') || process.env.LC_ALL?.includes('UTF-8') || true,
      width: process.stdout.columns || 80,
      height: process.stdout.rows || 24
    };
  }

  async playLogo(duration: number = 3000): Promise<void> {
    return new Promise((resolve) => {
      let frameIndex = 0;
      const frameCount = PixelArt.IONIX_LOGO_FRAMES.length;
      const frameDelay = 500; // 500ms per frame
      
      // Clear screen and hide cursor
      process.stdout.write('\x1b[2J\x1b[H\x1b[?25l');
      
      const interval = setInterval(() => {
        // Move cursor to top
        process.stdout.write('\x1b[H');
        
        // Render current frame
        const frame = PixelArt.getColoredLogo(frameIndex);
        frame.forEach(line => {
          console.log(line);
        });
        
        frameIndex = (frameIndex + 1) % frameCount;
      }, frameDelay);

      setTimeout(() => {
        clearInterval(interval);
        // Show cursor again
        process.stdout.write('\x1b[?25h');
        resolve();
      }, duration);
    });
  }

  async showSpinner(message: string, duration: number = 2000): Promise<void> {
    return new Promise((resolve) => {
      let frameIndex = 0;
      
      const interval = setInterval(() => {
        // Clear current line and move to beginning
        process.stdout.write('\r\x1b[K');
        
        const spinner = PixelArt.getSpinnerFrame(frameIndex);
        const coloredMessage = colors.muted(message);
        process.stdout.write(`${spinner} ${coloredMessage}`);
        
        frameIndex++;
      }, 100); // 10 FPS

      setTimeout(() => {
        clearInterval(interval);
        process.stdout.write('\r\x1b[K'); // Clear the line
        resolve();
      }, duration);
    });
  }

  showProgressBar(progress: number, message: string = ''): void {
    process.stdout.write('\r\x1b[K');
    const bar = PixelArt.createProgressBar(progress);
    const coloredMessage = colors.muted(message);
    process.stdout.write(`${bar} ${coloredMessage}`);
  }

  async animateProgress(duration: number = 3000, message: string = 'Processing...'): Promise<void> {
    return new Promise((resolve) => {
      const startTime = Date.now();
      
      const interval = setInterval(() => {
        const elapsed = Date.now() - startTime;
        const progress = Math.min(elapsed / duration, 1);
        
        this.showProgressBar(progress, message);
        
        if (progress >= 1) {
          clearInterval(interval);
          console.log(); // New line
          resolve();
        }
      }, 50); // 20 FPS
    });
  }

  showSuccess(message: string): void {
    const checkmark = PixelArt.getColoredIcon(PixelArt.CHECKMARK_ICON, 'success');
    console.log();
    checkmark.forEach(line => console.log(`  ${line}`));
    console.log();
    console.log(colors.successGrad(`  ✅ ${message}`));
    console.log();
  }

  showError(message: string): void {
    const xIcon = PixelArt.getColoredIcon(PixelArt.X_ICON, 'error');
    console.log();
    xIcon.forEach(line => console.log(`  ${line}`));
    console.log();
    console.log(colors.errorGrad(`  ❌ ${message}`));
    console.log();
  }

  async celebrationAnimation(): Promise<void> {
    return new Promise((resolve) => {
      let frameIndex = 0;
      const frames = PixelArt.CELEBRATION_FRAMES;
      
      // Clear some space
      console.log('\n'.repeat(3));
      
      const interval = setInterval(() => {
        // Move cursor up to overwrite previous frame
        process.stdout.write('\x1b[6A');
        
        const frame = frames[frameIndex % frames.length];
        frame.forEach(line => {
          console.log(colors.rainbow(`    ${line}    `));
        });
        console.log();
        
        frameIndex++;
      }, 300);

      setTimeout(() => {
        clearInterval(interval);
        resolve();
      }, 2000);
    });
  }

  clearScreen(): void {
    process.stdout.write('\x1b[2J\x1b[H');
  }

  moveCursor(x: number, y: number): void {
    process.stdout.write(`\x1b[${y};${x}H`);
  }

  hideCursor(): void {
    process.stdout.write('\x1b[?25l');
  }

  showCursor(): void {
    process.stdout.write('\x1b[?25h');
  }

  getCapabilities(): TerminalCapabilities {
    return this.capabilities;
  }

  // Graceful degradation for limited terminals
  fallbackDisplay(content: string[]): void {
    if (!this.capabilities.supportsColor) {
      // Strip colors and show plain text
      content.forEach(line => {
        console.log(line.replace(/\x1b\[[0-9;]*m/g, ''));
      });
    } else {
      content.forEach(line => console.log(line));
    }
  }
}