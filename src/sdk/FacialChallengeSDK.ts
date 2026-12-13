import * as piexif from 'piexifjs';
import { SDKUI } from './ui';
import { FaceVerifier } from './verification';
import { FaceLandmarker, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";

// Declare global types for OpenCV
declare global {
    interface Window {
        cv: any;
    }
}

export interface ChallengeConfig {
    challenges?: {
        count: number;
        timeout: number; // seconds
        thresholds?: Record<string, number>;
    };
    verification?: {
        enabled: boolean;
        threshold?: number;
    };
    api?: {
        liveness?: string;
        match?: string;
    };
    styles?: {
        primaryColor?: string;
        textColor?: string;
        bgColor?: string;
        successColor?: string;
        warningColor?: string;
        errorColor?: string;
    };
    debug?: boolean;
    onComplete?: (data: any) => void;
}

interface Challenge {
    name: string;
    key: string;
    threshold: number;
    cue: string;
    instruction: string;
    isDistance?: boolean;
    targetDistance?: number;
    distanceRange?: number;
}

const AVAILABLE_CHALLENGES: Challenge[] = [
    { name: "Look Up", key: "browInnerUp", threshold: 0.7, cue: "↑", instruction: "Raise your eyebrows" },
    { name: "Open Mouth", key: "jawOpen", threshold: 0.4, cue: "👄", instruction: "Open your mouth wide" },
    { name: "Look Left", key: "eyeLookInRight", threshold: 0.8, cue: "→", instruction: "Look to your left" },
    { name: "Look Right", key: "eyeLookOutRight", threshold: 0.8, cue: "←", instruction: "Look to your right" },
];

export class FacialChallengeSDK {
    private ui: SDKUI;
    private verifier: FaceVerifier;
    private config: ChallengeConfig;
    private debug: boolean = false;

    private faceLandmarker: FaceLandmarker | undefined;
    private activeChallenges: Challenge[] = [];
    private currentChallengeIndex = 0;
    private challengeStartTime = 0;
    private isRunning = false;
    private isScanning = false; // Phase 2: Scanning
    private video: HTMLVideoElement | null = null;
    private canvas: HTMLCanvasElement | null = null;
    private drawingUtils: DrawingUtils | undefined;

    // Continuous Verification State
    private lastVerificationTime = 0;
    private readonly VERIFICATION_INTERVAL = 2000; // Check every 2 seconds
    private isLocked = false;

    // Scanning Phase State
    private scanGoodFrames = 0;

    // Face Visibility Constants
    private readonly FACE_BOUNDARY_LANDMARKS = [68, 108, 337, 301, 345, 411, 426, 199, 32, 187, 147, 116, 139];
    private readonly IRIS_WIDTH_MM = 11.7;
    private readonly NORMALIZED_FOCAL_X = 1.40625;

    // Internal State
    private completedChallenges: Set<string> = new Set();
    private transitionInProgress = false;

    constructor(containerId: string, config: ChallengeConfig = {}) {
        this.config = {
            challenges: {
                count: 3,
                timeout: 5,
                ...config.challenges
            },
            verification: {
                enabled: true,
                threshold: 0.6,
                ...config.verification
            },
            api: config.api,
            styles: config.styles,
            onComplete: config.onComplete,
            debug: config.debug || false
        };

        this.debug = !!this.config.debug;
        this.ui = new SDKUI(containerId, this.config.styles);
        this.verifier = new FaceVerifier(this.config.api);
    }

    public async initialize() {
        this.ui.render();
        this.ui.updateInstruction("Checking Connection...");

        // 1. API Health Check
        const isOnline = await this.checkConnectivity();
        if (!isOnline) {
            this.ui.showFeedback("⚠️", "API Unavailable", 50000);
            this.ui.updateInstruction("Cannot connect to server. Please check network.");
            return;
        }

        this.ui.updateInstruction("Loading AI Models...");

        await Promise.all([
            this.verifier.loadModels(),
            this.setupMediaPipe()
        ]);

        this.ui.toggleLoading(false);
        this.startPreValidation();

        this.video = this.ui.getVideoElement();
        if (!this.video) {
            console.error("Video element not found");
            return;
        }

        this.canvas = this.ui.getCanvasElement();

        if (this.canvas) {
            const ctx = this.canvas.getContext('2d');
            if (ctx) this.drawingUtils = new DrawingUtils(ctx);
        }

        const stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
        });
        this.video.srcObject = stream;
        this.video.onloadeddata = () => {
            // Show canvas logic
            if (this.canvas) {
                // Always display block to maintain layout, but visibility might vary?
                // User request: "allow debug mode it should show the mesh".
                // Assuming non-debug implies no mesh but maybe we leave it on 'block' but draw nothing?
                this.canvas.style.display = 'block';
            }
            this.startPredictionLoop();
        };
    }

    private async checkConnectivity(): Promise<boolean> {
        if (!this.config.api?.liveness && !this.config.api?.match) return true; // No API to check

        try {
            if (this.config.api?.liveness) {
                await fetch(this.config.api.liveness, { method: 'HEAD', mode: 'no-cors' });
            }
            if (this.debug) console.log("API Connectivity Check: Message Sent (No Error)");
            return true;
        } catch (e) {
            if (this.debug) console.error("API Connectivity Check Failed:", e);
            return false;
        }
    }

    public stop() {
        this.handleClose();
    }

    private handleClose() {
        if (this.debug) console.log("Stopping SDK operation");
        this.isRunning = false;

        // Stop Camera
        if (this.video && this.video.srcObject) {
            const stream = this.video.srcObject as MediaStream;
            stream.getTracks().forEach(track => track.stop());
            this.video.srcObject = null;
        }

        if (this.config.onComplete) {
            this.config.onComplete({ success: false, reason: "Stopped" });
        }
    }

    private async injectScripts(): Promise<void> {
        if (window.cv && window.cv.Mat) return; // Already loaded

        return new Promise((resolve, reject) => {
            const cvScript = document.createElement('script');
            cvScript.src = './opencv.js';
            cvScript.onload = () => {
                let attempts = 0;
                const checkCv = () => {
                    if (window.cv && window.cv.Mat) resolve();
                    else if (attempts++ > 100) reject(new Error("OpenCV timed out"));
                    else setTimeout(checkCv, 50);
                };
                checkCv();
            };
            cvScript.onerror = () => reject(new Error("Failed to load OpenCV"));
            document.body.appendChild(cvScript);
        });
    }

    private async setupMediaPipe() {
        const filesetResolver = await FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
        );
        this.faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
            baseOptions: {
                modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
                delegate: "GPU"
            },
            outputFaceBlendshapes: true,
            runningMode: "VIDEO",
            numFaces: 1
        });
    }

    private generateChallenges() {
        const count = this.config.challenges?.count || 3;
        const shuffled = [...AVAILABLE_CHALLENGES].sort(() => 0.5 - Math.random());
        this.activeChallenges = shuffled.slice(0, count);

        const customThresholds = this.config.challenges?.thresholds;
        if (customThresholds) {
            this.activeChallenges.forEach(c => {
                if (customThresholds[c.name]) {
                    c.threshold = customThresholds[c.name];
                }
            });
        }
    }

    private startPreValidation() {
        this.ui.updateInstruction("Position face in frame & move closer");
        this.ui.showFeedback("👤", "Looking for face...", 999999);
    }

    private async start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this.ui.showFeedback("📸", "Checking Liveness...");
        const snapshot = this.captureSnapshot();

        if (!snapshot) {
            this.ui.showFeedback("❌", "Camera Error");
            this.isRunning = false;
            this.startPreValidation();
            return;
        }

        // Real Liveness Check
        const livenessResult = await this.verifier.checkLiveness(snapshot);

        if (livenessResult.error) {
            if (this.debug) console.warn("Liveness API Error:", livenessResult.error);
            this.ui.showFeedback("⚠️", "Connection Error");
            this.ui.updateInstruction("Network Issue. Retrying...");
            this.isRunning = false; // Reset to allow retry
            return;
        }

        if (!livenessResult.live) {
            this.lockSession(`Liveness Check Failed (Score: ${livenessResult.score})`);
            return;
        }

        const sessionLoaded = this.verifier.loadSession();
        if (!sessionLoaded) {
            this.verifier.setReferenceImage(snapshot);
        } else if (this.config.verification?.enabled) {
            const isMatch = await this.verifier.matchFace(snapshot);
            if (!isMatch) {
                this.lockSession("Identity Mismatch at Start");
                return;
            }
        }

        this.generateChallenges();
        this.currentChallengeIndex = 0;
        this.ui.showFeedback("✅", "Identity Verified");
        setTimeout(() => {
            this.startNextChallenge();
        }, 1000);
    }

    private startNextChallenge() {
        if (this.isLocked || this.transitionInProgress) return;
        this.transitionInProgress = true;

        if (this.currentChallengeIndex >= this.activeChallenges.length) {
            // Transition Phase
            this.ui.showFeedback("✅", "Challenges Complete!");
            this.ui.updateInstruction("Preparing ID Scanner...");
            this.ui.updateChallengeProgress(this.activeChallenges.length, this.activeChallenges.length);

            // Show Loader for smooth transition
            this.ui.toggleLoading(true);

            setTimeout(() => {
                this.startScanningPhase();
            }, 2000);
            return;
        }

        // Show Loader immediately after success
        this.ui.toggleLoading(true);
        this.ui.updateInstruction("Loading Next Challenge...");

        let count = 3;
        // Optional: Show countdown overlay if desired, or just loader
        // User requested: "immediately introduce the loader or timer... not flickering"
        // We'll use the inline transition overlay which has the timer
        this.ui.showTransition(true, count);

        const timer = setInterval(() => {
            count--;
            if (count > 0) {
                this.ui.showTransition(true, count);
            } else {
                clearInterval(timer);
                this.ui.showTransition(false); // Hide overlay
                this.ui.toggleLoading(false); // Hide loader
                this.transitionInProgress = false;
                this.launchChallenge();
            }
        }, 1000); // 3 seconds total delay
    }

    private launchChallenge() {
        const challenge = this.activeChallenges[this.currentChallengeIndex];
        this.ui.updateInstruction(`${challenge.instruction} (${challenge.cue})`);
        this.ui.showFeedback(challenge.cue, challenge.instruction, 1500);
        this.challengeStartTime = Date.now();

        this.ui.updateChallengeProgress(this.currentChallengeIndex + 1, this.activeChallenges.length);
        this.ui.updateTimeProgress(100);
    }

    private lockSession(reason: string) {
        this.isLocked = true;
        this.isRunning = false;
        this.isScanning = false;
        if (this.debug) console.error(`LOCK: ${reason}`);
        this.ui.showFeedback("🔒", "Authentication Failed");
        this.ui.updateInstruction("Session Locked: Incorrect Face Detected.");
        this.verifier.clearSession();
    }

    private async runContinuousVerification() {
        if (!this.isRunning && !this.isLocked) return;

        const snapshot = this.captureSnapshot();
        if (!snapshot) return;

        // Perform match in background
        const isMatch = await this.verifier.matchFace(snapshot);

        if (!isMatch) {
            if (!this.isLocked) {
                if (this.debug) console.warn("Continuous Verification Failed - Soft Locking...");
                this.isLocked = true;
                this.ui.showFeedback("🔒", "Authentication Paused");
                this.ui.updateInstruction("Incorrect Face. PLEASE RETURN.");
            }
        } else {
            // ONLY unlock if liveness is ALSO passing (or not checked recently/yet)
            // For simplicity, we assume liveness loop handles its own locking.
            // But to unlock, we need to be sure. 
            // Currently, if match passes, we unlock. 
            // If liveness failed recently, we might re-lock instantly.
            // A shared lock state is fine.
            // Unlocking logic:
            // Only unlock if we are currently locked AND liveness is also valid.
            // If liveness status is false, we must remain locked until it passes again.
            if (this.isLocked) {
                // Reverted to simple unlock on match since continuous liveness is disabled
                if (this.debug) console.log("Continuous Verification Resumed - Unlocked");
                this.isLocked = false;
                this.ui.showFeedback("✅", "Resuming...");
                this.ui.updateInstruction("Face Verified. Continuing...");
            }
        }
    }

    private captureSnapshot(): string | null {
        if (!this.video || !this.video.videoWidth) return null;

        const capCanvas = document.createElement('canvas');
        capCanvas.width = this.video.videoWidth;
        capCanvas.height = this.video.videoHeight;
        const ctx = capCanvas.getContext('2d');
        if (!ctx) return null;

        ctx.drawImage(this.video, 0, 0);
        return capCanvas.toDataURL('image/jpeg', 0.85);
    }

    private async startScanningPhase() {
        // Transition to ID Card SDK
        this.isRunning = false;
        this.isScanning = false;

        // Cleanup FaceLandmarker resources if needed
        if (this.video && this.video.srcObject) {
            const stream = this.video.srcObject as MediaStream;
            stream.getTracks().forEach(t => t.stop());
            this.video.srcObject = null;
        }

        // Dynamically import to avoid circular dependency if possible, or just use the class
        const { IDCardSDK } = await import('./IDCardSDK');

        const idSdk = new IDCardSDK({
            containerId: 'sdk-container', // Re-use same container
            styles: this.config.styles,
            onComplete: (result) => {
                if (this.config.onComplete) {
                    this.config.onComplete(result);
                }
            }
        });

        await idSdk.initialize();
    }

    private startPredictionLoop() {
        const loop = async () => {
            if (this.video && this.faceLandmarker && this.video.readyState >= 2) {
                const startTimeMs = performance.now();
                const results = this.faceLandmarker.detectForVideo(this.video, startTimeMs);

                // Check for results
                if (results.faceLandmarks && results.faceLandmarks.length > 0) {
                    const landmarks = results.faceLandmarks[0];

                    // --- DRAW FACE MASK ---
                    // "allow debug mode it should show the mesh" logic:
                    if (this.debug && this.canvas && this.drawingUtils) {
                        const ctx = this.canvas.getContext('2d');
                        if (ctx) {
                            ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
                            this.drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_TESSELATION, { color: "#FFFFFF40", lineWidth: 1 });
                            this.drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_CONTOURS, { color: "#E0E0E080", lineWidth: 2 });
                        }
                    } else if (this.canvas) {
                        // Ensure clear if NOT debug?
                        const ctx = this.canvas.getContext('2d');
                        if (ctx) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
                    }

                    // --- CONTINUOUS VERIFICATION (Runs always) ---
                    const now = Date.now();
                    if (now - this.lastVerificationTime > this.VERIFICATION_INTERVAL) {
                        this.lastVerificationTime = now;
                        this.runContinuousVerification();
                    }

                    // --- LOGIC GATING ---
                    if (this.isLocked) {
                        // While locked, show feedback
                        this.ui.showFeedback("🔒", "Incorrect Face");
                        this.ui.updateInstruction("Authentication Paused. Please return.");
                    } else if (!this.isRunning && !this.isScanning && this.activeChallenges.length === 0) {
                        this.checkPreValidation(landmarks);
                    } else if (this.isRunning) {
                        this.checkChallengeProgress(results);
                    } else if (this.isScanning) {
                        this.checkScanningProgress(results);
                    }
                } else {
                    // No face found
                    if (this.canvas) {
                        const ctx = this.canvas.getContext('2d');
                        if (ctx) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
                    }
                    if (this.isLocked) {
                        this.ui.showFeedback("🔒", "No Face Detected");
                    }
                }
            }
            if (this.isRunning || this.isScanning || !this.activeChallenges.length) {
                requestAnimationFrame(loop);
            }
        };
        loop();
    }

    private checkScanningProgress(results: any) {
        if (!this.canvas || !this.video) return;

        const landmarks = results.faceLandmarks[0];
        const canvasWidth = this.canvas.width;
        const canvasHeight = this.canvas.height;

        let minX = 1, minY = 1, maxX = 0, maxY = 0;
        landmarks.forEach((p: any) => {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        });

        const face = {
            x: minX * canvasWidth,
            y: minY * canvasHeight,
            width: (maxX - minX) * canvasWidth,
            height: (maxY - minY) * canvasHeight
        };
        const faceCenterX = face.x + face.width / 2;
        const faceCenterY = face.y + face.height / 2;

        const ovalCenterX = canvasWidth / 2;
        const ovalCenterY = canvasHeight / 2;
        const ovalRadiusX = canvasWidth / 2;
        const ovalRadiusY = canvasHeight / 2;

        const distanceX = Math.pow(faceCenterX - ovalCenterX, 2) / Math.pow(ovalRadiusX, 2);
        const distanceY = Math.pow(faceCenterY - ovalCenterY, 2) / Math.pow(ovalRadiusY, 2);
        const isInside = (distanceX + distanceY) <= 1;

        const faceArea = face.width * face.height;
        const ovalArea = Math.PI * (canvasWidth / 2) * (canvasHeight / 2);
        const faceAreaPercentage = (faceArea / ovalArea) * 100;

        if (!isInside) {
            this.ui.updateScanInstruction("Move inside the oval window");
            this.scanGoodFrames = 0;
            return;
        }

        if (faceAreaPercentage < 20) {
            this.ui.updateScanInstruction("Stay closer to the camera");
            this.scanGoodFrames = 0;
            return;
        }

        const blendshapes = results.faceBlendshapes && results.faceBlendshapes.length > 0 ? results.faceBlendshapes[0].categories : [];
        const getScore = (name: string) => {
            const s = blendshapes.find((c: any) => c.categoryName === name);
            return s ? s.score : 0;
        };

        const jawOpen = getScore('jawOpen');
        if (jawOpen > 0.15) {
            this.ui.updateScanInstruction("Close your mouth");
            this.scanGoodFrames = 0;
            return;
        }

        const smileLeft = getScore('mouthSmileLeft');
        const smileRight = getScore('mouthSmileRight');
        if (smileLeft > 0.3 || smileRight > 0.3) {
            this.ui.updateScanInstruction("Don't smile");
            this.scanGoodFrames = 0;
            return;
        }

        const blinkLeft = getScore('eyeBlinkLeft');
        const blinkRight = getScore('eyeBlinkRight');
        if (blinkLeft > 0.3 || blinkRight > 0.3) {
            this.ui.updateScanInstruction("Open your eyes or make sure you are looking directly at the camera");
            this.scanGoodFrames = 0;
            return;
        }

        const leftEyeY = landmarks[33].y;
        const rightEyeY = landmarks[263].y;
        const yDiff = Math.abs(leftEyeY - rightEyeY);

        if (yDiff > 0.05) {
            this.ui.updateScanInstruction("Hold your head straight");
            this.scanGoodFrames = 0;
            return;
        }

        this.ui.updateScanInstruction("Processing...");
        this.scanGoodFrames++;

        if (this.scanGoodFrames > 35) {
            this.finalizeScan(face);
        }
    }

    private finalizeScan(faceRect?: { x: number, y: number, width: number, height: number }) {
        if (!this.video) return;
        this.isScanning = false;
        this.ui.showFeedback("📸", "Processing...", 5000);

        try {
            const cv = window.cv;
            const video = this.video;

            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = video.videoWidth;
            tempCanvas.height = video.videoHeight;
            const tempCtx = tempCanvas.getContext('2d');
            if (!tempCtx) throw new Error("Could not get context");

            tempCtx.drawImage(video, 0, 0);
            const src = cv.imread(tempCanvas);

            const ZOOM_FACTOR = 1.5;
            const zoomWidth = Math.floor(src.cols / ZOOM_FACTOR);
            const zoomHeight = Math.floor(src.rows / ZOOM_FACTOR);
            const zoomRect = new cv.Rect(
                Math.floor((src.cols - zoomWidth) / 2),
                Math.floor((src.rows - zoomHeight) / 2),
                zoomWidth,
                zoomHeight
            );

            const zoomedSrc = src.roi(zoomRect);
            const dst = new cv.Mat();
            cv.resize(zoomedSrc, dst, new cv.Size(src.cols, src.rows), 0, 0, cv.INTER_LINEAR);

            let finalSrc = dst;

            if (faceRect) {
                const scaleX = finalSrc.cols / (this.canvas?.width || 1);
                const scaleY = finalSrc.rows / (this.canvas?.height || 1);
                const bufferRatio = 0.14;

                const fx = faceRect.x * scaleX;
                const fy = faceRect.y * scaleY;
                const fw = faceRect.width * scaleX;
                const fh = faceRect.height * scaleY;

                let bufferedX = Math.max(0, fx - fw * bufferRatio);
                let bufferedY = Math.max(0, fy - fh * bufferRatio);
                let bufferedWidth = Math.min(finalSrc.cols - bufferedX, fw * (1 + 2 * bufferRatio));
                let bufferedHeight = Math.min(finalSrc.rows - bufferedY, fh * (1 + 2 * bufferRatio));

                try {
                    const cropRect = new cv.Rect(bufferedX, bufferedY, bufferedWidth, bufferedHeight);
                    finalSrc = finalSrc.roi(cropRect);
                } catch (e) {
                    console.error("Crop failed", e);
                }
            }

            const canvas = document.createElement('canvas');
            cv.imshow(canvas, finalSrc);
            let imageData = canvas.toDataURL('image/jpeg', 0.95);

            const metadata = {
                "0th": {
                    [piexif.ImageIFD.Make]: "Face",
                    [piexif.ImageIFD.Model]: "FaceDetectionCamera"
                }
            };
            const exifStr = piexif.dump(metadata);
            imageData = piexif.insert(exifStr, imageData);

            this.verifier.clearSession();

            // Stop resources before callback (programmatic stop = success in this case?)
            // Actually finalizeScan -> Success.
            // But we reuse stop() which triggers onComplete(false)?
            // I should modify stop to accept a reason or suppress callback
            // For now, I'll manually stop here to avoid calling the hook negatively?
            // Or I'll just not call this.stop() and manually cleanup.
            // Or I'll assume this.stop() isn't called here, manual cleanup.
            this.isRunning = false;
            this.isScanning = false;
            if (this.video && this.video.srcObject) {
                const stream = this.video.srcObject as MediaStream;
                stream.getTracks().forEach(track => track.stop());
                this.video.srcObject = null;
            }

            if (this.config.onComplete) {
                this.config.onComplete({
                    success: true,
                    image: imageData,
                    timestamp: new Date().toISOString()
                });
            }

            src.delete();
            dst.delete();
            zoomedSrc.delete();
        } catch (e) {
            console.error("OpenCV/Piexif Error", e);
            this.ui.showFeedback("⚠️", "Processing Error");
        }
    }

    private checkChallengeProgress(results: any) {
        if (this.currentChallengeIndex >= this.activeChallenges.length || this.transitionInProgress) return;

        const challenge = this.activeChallenges[this.currentChallengeIndex];
        if (!challenge) return;

        const timeout = this.config.challenges?.timeout || 5;
        const elapsedTime = (Date.now() - this.challengeStartTime) / 1000;

        const timeRemaining = Math.max(0, timeout - elapsedTime);
        const timePercent = (timeRemaining / timeout) * 100;
        this.ui.updateTimeProgress(timePercent);

        if (elapsedTime > timeout) {
            if (this.debug) console.log("Challenge timeout, switching...");
            this.ui.showFeedback("⏱️", "Switching...");

            const available = AVAILABLE_CHALLENGES.filter(c =>
                c.name !== challenge.name && !this.completedChallenges.has(c.name)
            );

            if (available.length > 0) {
                const newChallenge = available[Math.floor(Math.random() * available.length)];
                this.activeChallenges[this.currentChallengeIndex] = newChallenge;

                this.challengeStartTime = Date.now();
                this.ui.updateInstruction(`${newChallenge.instruction} (${newChallenge.cue})`);
                this.ui.showFeedback(newChallenge.cue, newChallenge.instruction, 1000);
            }
            return;
        }

        let isMet = false;

        if (!this.checkFaceVisibility(results.faceLandmarks[0])) {
            this.ui.updateInstruction("Keep face in frame!");
            return;
        }

        if (challenge.isDistance) {
            const distance = this.calculateDistance(results.faceLandmarks[0]);
            const target = challenge.targetDistance || 30;
            const range = challenge.distanceRange || 10;
            isMet = Math.abs(distance - target) <= range;
        } else {
            if (results.faceBlendshapes && results.faceBlendshapes.length > 0) {
                const category = results.faceBlendshapes[0].categories.find((c: any) => c.categoryName === challenge.key);
                if (category) {
                    isMet = category.score >= challenge.threshold;
                }
            }
        }

        if (isMet) {
            this.ui.showFeedback("✅", "Great!");
            this.completedChallenges.add(challenge.name);
            this.currentChallengeIndex++;
            this.transitionInProgress = false;
            setTimeout(() => {
                this.startNextChallenge();
            }, 1000);
        }
    }

    private calculateDistance(landmarks: any[]) {
        const leftIrisLandmarks = [468, 469, 470, 471, 472];
        let minX = 1, maxX = 0;
        leftIrisLandmarks.forEach(idx => {
            const x = landmarks[idx].x;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
        });
        const dx = maxX - minX;
        if (!this.video || this.video.videoWidth === 0) return 0;
        return ((this.NORMALIZED_FOCAL_X * this.IRIS_WIDTH_MM) / dx) / 10;
    }

    private checkPreValidation(landmarks: any[]) {
        const isVisible = this.checkFaceVisibility(landmarks);
        const distance = this.calculateDistance(landmarks);

        if (this.debug) console.log(`Distance: ${distance.toFixed(2)} cm`);

        if (!isVisible) {
            this.ui.updateInstruction("Position your face fully within the frame");
            this.ui.showFeedback("⚠️", "Adjust Face", 500);
            return;
        }

        if (distance > 70) {
            this.ui.updateInstruction("Position your face closer to the camera");
            this.ui.showFeedback("🔍", "Move Closer", 500);
            return;
        }

        const IDEAL_DISTANCE = 30; // cm
        const DISTANCE_TOLERANCE = 20; // +/- cm

        if (distance < (IDEAL_DISTANCE - DISTANCE_TOLERANCE)) {
            this.ui.updateInstruction("Move Back");
            this.ui.showFeedback("🔙", "Too Close", 500);
            return;
        }

        this.ui.updateInstruction("Face is properly positioned on the oval window");
        this.ui.showFeedback("✅", "Hold Steady...", 1000);

        setTimeout(() => {
            this.start();
        }, 1000);
    }

    private checkFaceVisibility(landmarks: any[]): boolean {
        if (!this.canvas) return false;

        const margin = 20;
        const canvasWidth = this.canvas.width;
        const canvasHeight = this.canvas.height;

        for (const idx of this.FACE_BOUNDARY_LANDMARKS) {
            if (idx < landmarks.length) {
                const point = landmarks[idx];
                const x = point.x * canvasWidth;
                const y = point.y * canvasHeight;

                if (x < margin || x > canvasWidth - margin || y < margin || y > canvasHeight - margin) {
                    return false;
                }
            }
        }
        return true;
    }
}
