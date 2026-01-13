import { colors } from './ColorTheme';

export class PixelArt {
  // Animated Ionix logo frames
  static readonly IONIX_LOGO_FRAMES = [
    // Frame 1
    [
      '╔═══════════════════════════════════════════════════════════╗',
      '║                                                           ║',
      '║    ██╗ ██████╗ ███╗   ██╗██╗██╗  ██╗                     ║',
      '║    ██║██╔═══██╗████╗  ██║██║╚██╗██╔╝                     ║',
      '║    ██║██║   ██║██╔██╗ ██║██║ ╚███╔╝                      ║',
      '║    ██║██║   ██║██║╚██╗██║██║ ██╔██╗                      ║',
      '║    ██║╚██████╔╝██║ ╚████║██║██╔╝ ██╗                     ║',
      '║    ╚═╝ ╚═════╝ ╚═╝  ╚═══╝╚═╝╚═╝  ╚═╝                     ║',
      '║                                                           ║',
      '║           Production-Grade AI Agent Framework             ║',
      '║                                                           ║',
      '╚═══════════════════════════════════════════════════════════╝'
    ],
    // Frame 2 - with glow effect
    [
      '╔═══════════════════════════════════════════════════════════╗',
      '║                                                           ║',
      '║    ▓▓╗ ▓▓▓▓▓▓╗ ▓▓▓╗   ▓▓╗▓▓╗▓▓╗  ▓▓╗                     ║',
      '║    ▓▓║▓▓╔═══▓▓╗▓▓▓▓╗  ▓▓║▓▓║╚▓▓╗▓▓╔╝                     ║',
      '║    ▓▓║▓▓║   ▓▓║▓▓╔▓▓╗ ▓▓║▓▓║ ╚▓▓▓╔╝                      ║',
      '║    ▓▓║▓▓║   ▓▓║▓▓║╚▓▓╗▓▓║▓▓║ ▓▓╔▓▓╗                      ║',
      '║    ▓▓║╚▓▓▓▓▓▓╔╝▓▓║ ╚▓▓▓▓║▓▓║▓▓╔╝ ▓▓╗                     ║',
      '║    ╚═╝ ╚═════╝ ╚═╝  ╚═══╝╚═╝╚═╝  ╚═╝                     ║',
      '║                                                           ║',
      '║           Production-Grade AI Agent Framework             ║',
      '║                                                           ║',
      '╚═══════════════════════════════════════════════════════════╝'
    ]
  ];

  // Pixel art icons
  static readonly BRAIN_ICON = [
    '  ▄▄▄▄▄▄▄  ',
    ' ▄███████▄ ',
    '███▄▄▄▄███',
    '███████████',
    '▀███████▀ ',
    '  ▀▀▀▀▀▀▀  '
  ];

  static readonly GEAR_ICON = [
    '  ▄▄█▄▄  ',
    ' ▄█████▄ ',
    '███▄▄▄███',
    '███████████',
    ' ▀█████▀ ',
    '  ▀▀█▀▀  '
  ];

  static readonly ROCKET_ICON = [
    '    ▲    ',
    '   ███   ',
    '  █████  ',
    ' ███████ ',
    '█████████',
    '  █▄▄▄█  ',
    '  █   █  '
  ];

  static readonly SHIELD_ICON = [
    '   ▄█▄   ',
    '  █████  ',
    ' ███████ ',
    '█████████',
    '█████████',
    ' ███████ ',
    '  █████  ',
    '   ███   '
  ];

  static readonly CHECKMARK_ICON = [
    '        ▄',
    '      ▄██',
    '    ▄████',
    '  ▄██████',
    '▄████████',
    '████████ ',
    '██████   ',
    '████     ',
    '██       '
  ];

  static readonly X_ICON = [
    '██     ██',
    '███   ███',
    ' ███ ███ ',
    '  █████  ',
    '   ███   ',
    '  █████  ',
    ' ███ ███ ',
    '███   ███',
    '██     ██'
  ];

  // Loading spinner frames
  static readonly SPINNER_FRAMES = [
    '⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'
  ];

  // Progress bar components
  static readonly PROGRESS_FULL = '█';
  static readonly PROGRESS_EMPTY = '░';
  static readonly PROGRESS_PARTIAL = ['▏', '▎', '▍', '▌', '▋', '▊', '▉'];

  // Animated celebration frames
  static readonly CELEBRATION_FRAMES = [
    [
      '    ✨    ',
      '  ✨ ✨  ',
      '✨  🎉  ✨',
      '  ✨ ✨  ',
      '    ✨    '
    ],
    [
      '  ✨ ✨  ',
      '✨  🎉  ✨',
      '  ✨🎊✨  ',
      '✨  🎉  ✨',
      '  ✨ ✨  '
    ],
    [
      '✨  🎉  ✨',
      '  ✨🎊✨  ',
      '🎉 ✨🎉 ✨',
      '  ✨🎊✨  ',
      '✨  🎉  ✨'
    ]
  ];

  // Apply colors to logo
  static getColoredLogo(frameIndex: number = 0): string[] {
    const frame = this.IONIX_LOGO_FRAMES[frameIndex % this.IONIX_LOGO_FRAMES.length];
    return frame.map((line, index) => {
      if (index >= 2 && index <= 7) {
        // Color the IONIX text with gradient
        return colors.brandGradient(line);
      } else if (index === 9) {
        // Color the subtitle
        return colors.muted(line);
      } else {
        // Border and empty lines
        return colors.primary(line);
      }
    });
  }

  // Apply colors to icons
  static getColoredIcon(icon: string[], color: 'primary' | 'success' | 'warning' | 'error' | 'info' = 'primary'): string[] {
    const colorFn = {
      primary: colors.primary,
      success: colors.success,
      warning: colors.warning,
      error: colors.error,
      info: colors.info
    }[color];

    return icon.map(line => colorFn(line));
  }

  // Create a progress bar
  static createProgressBar(progress: number, width: number = 20): string {
    const filled = Math.floor(progress * width);
    const empty = width - filled;
    
    const bar = colors.success(this.PROGRESS_FULL.repeat(filled)) + 
                colors.muted(this.PROGRESS_EMPTY.repeat(empty));
    
    return `[${bar}] ${Math.round(progress * 100)}%`;
  }

  // Create animated spinner
  static getSpinnerFrame(frameIndex: number): string {
    return colors.primary(this.SPINNER_FRAMES[frameIndex % this.SPINNER_FRAMES.length]);
  }
}