import chalk from 'chalk';
import gradient from 'gradient-string';

export interface ColorTheme {
  primary: {
    blue: string;
    green: string;
    purple: string;
  };
  secondary: {
    orange: string;
    cyan: string;
  };
  neutral: {
    white: string;
    gray: string;
    red: string;
  };
}

export class ColorRenderer {
  private theme: ColorTheme = {
    primary: {
      blue: '#0066CC',
      green: '#00AA44', 
      purple: '#8844CC'
    },
    secondary: {
      orange: '#FF6600',
      cyan: '#00CCAA'
    },
    neutral: {
      white: '#FFFFFF',
      gray: '#666666',
      red: '#CC0000'
    }
  };

  // Brand gradient for Ionix
  ionixGradient = gradient(['#0066CC', '#8844CC']);
  successGradient = gradient(['#00AA44', '#00CCAA']);
  warningGradient = gradient(['#FF6600', '#FFAA00']);
  errorGradient = gradient(['#CC0000', '#FF3333']);

  // Primary colors
  primary(text: string): string {
    return chalk.hex(this.theme.primary.blue)(text);
  }

  success(text: string): string {
    return chalk.hex(this.theme.primary.green)(text);
  }

  accent(text: string): string {
    return chalk.hex(this.theme.primary.purple)(text);
  }

  // Secondary colors
  warning(text: string): string {
    return chalk.hex(this.theme.secondary.orange)(text);
  }

  info(text: string): string {
    return chalk.hex(this.theme.secondary.cyan)(text);
  }

  // Neutral colors
  text(text: string): string {
    return chalk.hex(this.theme.neutral.white)(text);
  }

  muted(text: string): string {
    return chalk.hex(this.theme.neutral.gray)(text);
  }

  error(text: string): string {
    return chalk.hex(this.theme.neutral.red)(text);
  }

  // Special effects
  bold(text: string): string {
    return chalk.bold(text);
  }

  dim(text: string): string {
    return chalk.dim(text);
  }

  // Gradients
  brandGradient(text: string): string {
    return this.ionixGradient(text);
  }

  successGrad(text: string): string {
    return this.successGradient(text);
  }

  warningGrad(text: string): string {
    return this.warningGradient(text);
  }

  errorGrad(text: string): string {
    return this.errorGradient(text);
  }

  // Highlight with background
  highlight(text: string): string {
    return chalk.bgHex(this.theme.primary.blue).hex(this.theme.neutral.white)(` ${text} `);
  }

  // Create rainbow effect
  rainbow(text: string): string {
    return gradient.rainbow(text);
  }
}

export const colors = new ColorRenderer();