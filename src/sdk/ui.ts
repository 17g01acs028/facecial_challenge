export class SDKUI {
    private container: HTMLElement;
    private styles: any;

    constructor(containerId: string, styles: any = {}) {
        const element = document.getElementById(containerId);
        if (!element) throw new Error(`Container with ID ${containerId} not found`);
        this.container = element;
        this.styles = styles;
        this.injectStyles();
    }

    private injectStyles() {
        // Defaults
        const primary = this.styles.primaryColor || '#3a86ff';
        const text = this.styles.textColor || '#333';
        const bg = this.styles.bgColor || '#d3d3d3';
        const success = this.styles.successColor || '#28a745';
        const warning = this.styles.warningColor || '#ffc107';
        const error = this.styles.errorColor || '#dc3545';

        const style = document.createElement('style');
        style.textContent = `
            :root {
                --primary-color: ${primary};
                --text-color: ${text};
                --bg-color: ${bg};
                --success-color: ${success};
                --warning-color: ${warning};
                --error-color: ${error};
            }

            .fc-sdk-container {
                font-family: 'Roboto', sans-serif;
                background: var(--bg-color);
                color: #fff;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                height: 100vh;
                margin: 0;
                width: 100%;
            }

            .fc-instruction-box {
                display: flex;
                justify-content: center;
                align-items: center;
                padding: 10px;
                background-color: #fff;
                color: #c3002f;
                box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
                border-radius: 5px;
                margin-top: 7px;
                margin-bottom: 20px;
                font-size: 1.5rem;
                font-weight: bold;
                text-align: center;
                min-width: 300px;
            }

            /* Default Camera Input (Oval - Vertical) */
            .camera-input {
                width: 250px;
                height: 370px;
                position: relative;
                overflow: hidden;
                border-radius: 50%;
                transform: scale(1.0);
                margin-top: 20px;
                background: #000;
            }

            .camera-input.id-mode {
                border-radius: 15px; /* Rounded Rectangle for ID */
                width: 320px;
                height: 200px;
                background: rgba(0,0,0,0.5);
                border: 2px dashed rgba(255,255,255,0.8);
                margin-top: 0;
            }

            #fc-webcam {
                width: 100%;
                height: 100%;
                object-fit: cover;
                transition: transform 0.3s ease-in-out;
                transform: scaleX(-1) scale(1.5);
            }
            /* When in ID mode, don't mirror if it's back camera (usually) - handled by JS */

            #fc-canvas {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                border-radius: 50%; /* Default oval */
                transform: scaleX(-1) scale(1.5);
                display: none; /* Only show for debug or result */
            }
            .camera-input.id-mode #fc-canvas {
                border-radius: 15px;
            }

            @media (max-width: 600px) {
                .camera-input { width: 300px; height: 400px; }
                .camera-input.id-mode { width: 90%; height: 220px; }
                .fc-instruction-box { font-size: 1.2rem; }
            }
            @media (min-width: 601px) and (max-width: 1024px) {
                .camera-input { width: 270px; height: 390px; }
                .fc-instruction-box { font-size: 1.4rem; }
            }
            @media (min-width: 1025px) {
                /* Remove fixed 400x400 to allow oval base style */
                 .camera-input { width: 350px; height: 500px; } /* Optional larger oval for desktop, or match base */
            }
            @media (min-width: 2200px) {
                 .camera-input { max-width: 350px; }
            }

            .fc-loader {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                font-size: 48px;
                color: #e53935;
                display: none;
            }
            
            /* Add Spinner CSS */
            @keyframes spin { 0% { transform: translate(-50%, -50%) rotate(0deg); } 100% { transform: translate(-50%, -50%) rotate(360deg); } }
            .fc-loader::after {
                content: "⏳"; /* Simple spinner */
                display: block;
                animation: spin 1s linear infinite;
            }
            .fc-close-button {
                position: fixed;
                top: 15px;
                right: 15px; /* Top Right */
                background: rgba(255, 255, 255, 0.2); /* Subtle pill background */
                border: none;
                color: #fff;
                cursor: pointer;
                z-index: 2000;
                padding: 10px;
                border-radius: 50%;
                width: 40px;
                height: 40px;
                display: flex;
                align-items: center;
                justify-content: center;
                transition: background 0.2s ease;
                backdrop-filter: blur(4px);
            }
            .fc-close-button:hover {
                background: rgba(255, 0, 0, 0.7); /* Red on hover */
            }
            .fc-close-icon {
                width: 24px;
                height: 24px;
                fill: currentColor;
            }
            @media (max-width: 600px) {
                .fc-close-button { top: 10px; right: 10px; width: 35px; height: 35px; }
                .fc-close-icon { width: 20px; height: 20px; }
            }
            /* Compact Layout Styles */
            .fc-progress-container {
                width: 100%;
                display: flex;
                flex-direction: column;
                align-items: center;
                margin-bottom: 20px;
                position: relative; /* Not absolute */
                top: auto;
                right: auto;
            }

            .fc-circular-progress {
                width: 50px;
                height: 50px;
                border-radius: 50%;
                background: conic-gradient(var(--primary-color) 0%, rgba(255,255,255,0.2) 0%);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 14px;
                font-weight: bold;
                position: relative;
                color: var(--primary-color);
                background-color: #fff; /* White background for visibility */
                box-shadow: 0 2px 5px rgba(0,0,0,0.1);
            }
            
            .fc-circular-progress::before {
                content: '';
                position: absolute;
                width: 40px;
                height: 40px;
                background: var(--bg-color); /* Inner circle */
                border-radius: 50%;
            }

            .fc-loader {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0,0,0,0.6); /* Dark overlay inside oval */
                display: none;
                z-index: 10;
                display: flex;
                align-items: center;
                justify-content: center;
                border-radius: 50%; /* Match oval */
            }
            
            .fc-loader-spinner {
                width: 50px;
                height: 50px;
                border: 5px solid #fff;
                border-bottom-color: transparent;
                border-radius: 50%;
                display: inline-block;
                animation: rotation 1s linear infinite;
            }

            @keyframes rotation {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
            }

            .fc-transition-inline {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0,0,0,0.85);
                display: none;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                z-index: 20;
                border-radius: 50%;
                color: white;
            }
            .fc-transition-count {
                font-size: 4rem;
                font-weight: bold;
                margin-bottom: 10px;
            }
            .fc-transition-text {
                font-size: 1.2rem;
                text-align: center;
                padding: 0 20px;
            }
        `;
        document.head.appendChild(style);
    }

    public render() {
        this.container.innerHTML = `
            <div class="fc-sdk-container">
                <!-- Progress Indicators (Moved Inside, Top) -->
                <div class="fc-progress-container">
                    <div class="fc-circular-progress" id="fc-challenge-progress">
                        <span class="fc-progress-text" id="fc-challenge-text">1/3</span>
                    </div>
                </div>

                <!-- Instruction Above Oval -->
                <div class="fc-instruction-box" id="fc-instruction">Initializing...</div>

                <div class="camera-input">
                    <video id="fc-webcam" autoplay playsinline muted></video>
                    <canvas id="fc-canvas"></canvas>
                    
                    <!-- Inline Loader inside Oval -->
                    <div id="fc-loader" class="fc-loader" style="display:none;">
                        <span class="fc-loader-spinner"></span>
                    </div>

                    <!-- Inline Transition Overlay inside Oval -->
                    <div id="fc-transition" class="fc-transition-inline" style="display:none;">
                        <div class="fc-transition-count" id="fc-transition-count">3</div>
                        <div class="fc-transition-text">Next Challenge...</div>
                    </div>
                </div>

                <!-- Linear Time Progress (Below Oval) -->
                <div class="fc-linear-progress-container" style="margin-top: 20px; position: relative;">
                    <div id="fc-time-bar" class="fc-linear-progress-bar"></div>
                </div>
            </div>
        `;
    }

    // Methods to bridge SDK logic to new UI
    public updateInstruction(text: string) {
        const el = document.getElementById('fc-instruction');
        if (el) el.textContent = text;
    }

    public toggleLoading(show: boolean) {
        const el = document.getElementById('fc-loader');
        if (el) el.style.display = show ? 'flex' : 'none';
    }

    // For compatibility with calls, although visual overlay is gone
    public showStartScreen(onStart: () => void) {
        // Auto-start or simple confirm
        onStart();
    }

    public showFeedback(icon: string, text: string, duration = 1500) {
        // Show in instruction box temporarily
        const el = document.getElementById('fc-instruction');
        if (el) {
            const originalText = el.textContent;
            el.textContent = `${icon} ${text}`;
            if (duration < 5000) {
                setTimeout(() => { if (el) el.textContent = originalText || ""; }, duration);
            }
        }
    }

    public updateProgress(_percent: number) { } // Legacy

    public updateChallengeProgress(current: number, total: number) {
        const el = document.getElementById('fc-challenge-progress');
        const text = document.getElementById('fc-challenge-text');
        if (el && text) {
            text.textContent = `${current}/${total}`;
            const percent = (current / total) * 100;
            el.style.background = `conic-gradient(var(--primary-color) ${percent}%, var(--bg-color) ${percent}%)`;
        }
    }

    public updateTimeProgress(percent: number) {
        const el = document.getElementById('fc-time-bar');
        if (el) el.style.width = `${percent}%`;
    }

    public showTransition(show: boolean, count: number = 3) {
        const el = document.getElementById('fc-transition');
        const countEl = document.getElementById('fc-transition-count');
        if (el && countEl) {
            el.style.display = show ? 'flex' : 'none';
            countEl.textContent = count.toString();
        }
    }

    public showScanner(show: boolean) {
        if (show) this.updateInstruction("Keep Your Face In The Frame");
    }

    public setIDScanMode(enabled: boolean) {
        const camInput = this.container.querySelector('.camera-input');
        if (camInput) {
            if (enabled) camInput.classList.add('id-mode');
            else camInput.classList.remove('id-mode');
        }
    }

    public updateScanInstruction(text: string) {
        this.updateInstruction(text);
    }

    public bindCloseButton(onClose: () => void) {
        const btn = document.getElementById('fc-close-btn');
        if (btn) {
            btn.onclick = (e) => {
                e.preventDefault();
                onClose();
            };
        }
    }

    public getVideoElement(): HTMLVideoElement {
        return document.getElementById('fc-webcam') as HTMLVideoElement;
    }

    public getCanvasElement(): HTMLCanvasElement {
        return document.getElementById('fc-canvas') as HTMLCanvasElement;
    }
}
