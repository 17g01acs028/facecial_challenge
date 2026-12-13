import * as piexif from 'piexifjs';
import { SDKUI } from './ui';

declare global {
    interface Window {
        cv: any;
        Utils: any;
    }
}

export interface IDCardConfig {
    containerId: string;
    styles?: any;
    debug?: boolean;
    onComplete?: (data: any) => void;
}

export class IDCardSDK {
    private ui: SDKUI;
    private config: IDCardConfig;
    private video: HTMLVideoElement | null = null;
    private canvas: HTMLCanvasElement | null = null;
    private isRunning = false;
    private classifier: any = null;
    private src: any = null;
    private dst: any = null;
    private cap: any = null; // VideoCapture
    private stream: MediaStream | null = null;
    private detectionInterval: any = null;

    private readonly HAARCASCADE_URL = './haarcascade_frontalface_default.xml';

    constructor(config: IDCardConfig) {
        this.config = config;
        this.ui = new SDKUI(config.containerId, config.styles);
    }

    public async initialize() {
        this.ui.render();
        this.ui.setIDScanMode(true);
        this.ui.updateInstruction("Loading ID Scanner...");
        this.ui.toggleLoading(true);

        try {
            await this.loadOpenCV();
            await this.initCamera();
            this.ui.toggleLoading(false);
            this.startScanning();
        } catch (e) {
            console.error(e);
            this.ui.showFeedback("❌", "Initialization Failed");
            this.ui.updateInstruction("Failed to load scanner.");
        }
    }

    private async loadOpenCV(): Promise<void> {
        return new Promise((resolve, reject) => {
            if (window.cv && window.cv.Mat) {
                resolve();
                return;
            }

            const script = document.createElement('script');
            script.src = './opencv.js'; // Ensure this path is correct relative to index.html
            script.onload = () => {
                const checkCv = () => {
                    if (window.cv && window.cv.Mat) resolve();
                    else setTimeout(checkCv, 50);
                };
                checkCv();
            };
            script.onerror = () => reject(new Error("Failed to load OpenCV"));
            document.body.appendChild(script);
        });
    }

    private async initCamera() {
        this.video = this.ui.getVideoElement();
        this.canvas = this.ui.getCanvasElement();

        if (!this.video) throw new Error("Video element not found");

        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: 'environment', // Use back camera for ID if available
                width: { ideal: 1920 },
                height: { ideal: 1080 }
            }
        });
        this.stream = stream;
        this.video.srcObject = stream;

        return new Promise<void>((resolve) => {
            if (this.video) {
                this.video.onloadedmetadata = () => {
                    resolve();
                };
            }
        });
    }

    private async startScanning() {
        if (!this.video || !this.canvas || !window.cv) return;
        this.isRunning = true;
        this.ui.updateInstruction("Position ID Card Face within Frame");

        const cv = window.cv;

        // Ensure video is ready
        if (this.video.videoWidth === 0 || this.video.videoHeight === 0) {
            await new Promise<void>(resolve => {
                if (this.video) {
                    this.video.onloadeddata = () => resolve();
                } else resolve();
            });
        }

        // Initialize OpenCV Mat (Initial size)
        this.src = new cv.Mat(this.video.videoHeight, this.video.videoWidth, cv.CV_8UC4);
        this.dst = new cv.Mat(this.video.videoHeight, this.video.videoWidth, cv.CV_8UC4);
        this.cap = new cv.VideoCapture(this.video);

        // Load Classifier
        try {
            await this.loadCascade();
            this.processFrame();
        } catch (e) {
            console.error("Cascade Error", e);
            this.ui.showFeedback("⚠️", "Model Error");
        }
    }

    private async loadCascade(): Promise<void> {
        return new Promise((resolve, reject) => {
            const cv = window.cv;
            this.classifier = new cv.CascadeClassifier();

            // Fetch XML content
            fetch(this.HAARCASCADE_URL)
                .then(resp => {
                    if (!resp.ok) throw new Error("XML not found");
                    return resp.arrayBuffer();
                })
                .then(buffer => {
                    const data = new Uint8Array(buffer);
                    cv.FS_createDataFile('/', 'haarcascade.xml', data, true, false, false);
                    this.classifier.load('haarcascade.xml');
                    resolve();
                })
                .catch(reject);
        });
    }

    private processFrame() {
        if (!this.isRunning || !this.video || !this.src || !this.cap) return;

        const cv = window.cv;

        try {
            // Check for dimension mismatch (handling rotation/resize)
            if (this.video.videoWidth !== this.src.cols || this.video.videoHeight !== this.src.rows) {
                if (this.video.videoWidth === 0 || this.video.videoHeight === 0) return; // Not ready

                this.src.delete();
                this.dst.delete();
                this.src = new cv.Mat(this.video.videoHeight, this.video.videoWidth, cv.CV_8UC4);
                this.dst = new cv.Mat(this.video.videoHeight, this.video.videoWidth, cv.CV_8UC4);
            }

            // Read frame
            this.cap.read(this.src);

            const gray = new cv.Mat();
            cv.cvtColor(this.src, gray, cv.COLOR_RGBA2GRAY, 0);

            const faces = new cv.RectVector();
            const msize = new cv.Size(0, 0);

            // Detect
            this.classifier.detectMultiScale(gray, faces, 1.1, 3, 0, msize, msize);

            if (faces.size() > 0) {
                // Find largest face (assumed to be ID face)
                let maxArea = 0;
                let maxFace = null;

                for (let i = 0; i < faces.size(); ++i) {
                    const face = faces.get(i);
                    const area = face.width * face.height;
                    if (area > maxArea) {
                        maxArea = area;
                        maxFace = face;
                    }
                }

                if (maxFace) {
                    this.ui.showFeedback("📸", "ID Face Detected", 500);
                    // Check stability or position logic here?
                    // For now, auto-capture if stable for X frames?
                    // mimicking the user's logic: if face is good, capture.

                    this.captureIDFace(maxFace);
                }
            } else {
                this.ui.showFeedback("", ""); // Clear sticky feedback
            }

            gray.delete();
            faces.delete();
        } catch (err) {
            console.error(err);
        }

        requestAnimationFrame(() => this.processFrame());
    }

    private captureIDFace(faceRect: any) {
        if (!this.isRunning) return;
        this.isRunning = false; // Stop loop
        this.ui.toggleLoading(true);
        this.ui.showFeedback("✅", "Processing ID...");

        try {
            // Crop Face
            const cv = window.cv;
            const rect = new cv.Rect(faceRect.x, faceRect.y, faceRect.width, faceRect.height);
            const cropped = this.src.roi(rect);

            const canvas = document.createElement('canvas');
            cv.imshow(canvas, cropped);

            let idFaceData = canvas.toDataURL('image/jpeg', 0.95);

            // Add Exif?
            // Clean up
            cropped.delete();
            this.stop();

            if (this.config.onComplete) {
                this.config.onComplete({
                    success: true,
                    image: idFaceData,
                    timestamp: new Date().toISOString()
                });
            }

        } catch (e) {
            console.error("Capture Failed", e);
            this.isRunning = true; // Retry
            this.ui.toggleLoading(false);
        }
    }

    public stop() {
        this.isRunning = false;
        if (this.stream) {
            this.stream.getTracks().forEach(t => t.stop());
            this.stream = null;
        }
        if (this.src) this.src.delete();
        if (this.dst) this.dst.delete();
        if (this.classifier) this.classifier.delete();
        // cap doesn't always have a delete method in some js pointers, but usually does
        // if (this.cap) this.cap.delete(); // Be careful causing segfaults if specific version doesn't support
        this.ui.toggleLoading(false);
    }
}
