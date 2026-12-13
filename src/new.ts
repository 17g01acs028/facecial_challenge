import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

// Element references with type casting
const videoBlendShapes = document.getElementById("video-blend-shapes");
const instructionText = document.getElementById("instruction-text");
const visualCue = document.getElementById("visual-cue");
const loadingMessage = document.getElementById("loading-message");
// const webCam = document.getElementById("webcam") as HTMLVideoElement | null; // Unused
const challengeInstructions = document.getElementById("challenge-instructions");
const placeholder = document.querySelector('.placeholder');
// Note: progress-step classes are not present in main.ts, handling gracefully
const progressSteps = document.querySelectorAll('.progress-step');
// Note: progress-indicator is also missing or named differently in main.ts
const progressIndicator = document.querySelector('.progress-indicator') as HTMLElement | null;
const challengeCompleteOverlay = document.getElementById('challenge-complete');
const completeTitle = document.getElementById('complete-title');
const completeEmoji = document.getElementById('complete-emoji');
const completeMessage = document.getElementById('complete-message');
const nextChallengeBtn = document.getElementById('next-challenge-btn');
const confettiContainer = document.getElementById('confetti-container');
const distanceDisplay = document.getElementById('distance-display');
const distanceChallengeInfo = document.getElementById('distance-challenge-info');
const distanceRange = document.getElementById('distance-range');
const faceVisibilityStatus = document.getElementById('face-visibility-status');
const faceCameraVisibilityDistanceStatus = document.getElementById('face-camera-visibility-distance-status');

let faceLandmarker: FaceLandmarker | undefined;
let runningMode: "IMAGE" | "VIDEO" = "IMAGE";
let enableWebcamButton: HTMLElement | null;
let webcamRunning = false;
// let progressValue = 1; // Unused
const videoWidth = 370;

// Distance calculation variables
let currentDistance = 0;
const IRIS_WIDTH_MM = 11.7; // Average iris width in mm
const NORMALIZED_FOCAL_X = 1.40625; // Logitech HD Pro C922 normalized focal length

// Face visibility check landmarks
const FACE_BOUNDARY_LANDMARKS = [68, 108, 337, 301, 345, 411, 426, 199, 32, 187, 147, 116, 139];
let isFaceVisible = false;

interface Challenge {
    name: string;
    key: string;
    threshold: number;
    cue: string;
    animation: string;
    instruction: string;
    emoji: string;
    completionMessage: string;
    isDistance?: boolean;
    targetDistance?: number;
    distanceRange?: number;
}

const challenges: Challenge[] = [
    {
        name: "Look Up",
        key: "browInnerUp",
        threshold: 0.7,
        cue: "↑",
        animation: "bounce",
        instruction: "Raise your eyebrows",
        emoji: "😮",
        completionMessage: "Great job raising your eyebrows!"
    },
    {
        name: "Open Mouth",
        key: "jawOpen",
        threshold: 0.4,
        cue: "👄",
        animation: "pulse",
        instruction: "Open your mouth wide",
        emoji: "😲",
        completionMessage: "Perfect mouth opening!"
    },
    {
        name: "Look Left",
        key: "eyeLookInRight",
        threshold: 0.8,
        cue: "→",
        animation: "bounce",
        instruction: "Look to your left",
        emoji: "👀",
        completionMessage: "Nice eye movement to the left!"
    },
    {
        name: "Look Right",
        key: "eyeLookOutRight",
        threshold: 0.8,
        cue: "←",
        animation: "bounce",
        instruction: "Look to your right",
        emoji: "👁️",
        completionMessage: "Excellent eye movement to the right!"
    },
    {
        name: "Move Closer",
        key: "distance",
        threshold: 0,
        cue: "📏",
        animation: "pulse",
        instruction: "Move closer to the camera",
        emoji: "📍",
        completionMessage: "Perfect! You moved closer to the camera!",
        isDistance: true,
        targetDistance: 25,
        distanceRange: 5
    },
    {
        name: "Move Away",
        key: "distance",
        threshold: 0,
        cue: "📏",
        animation: "pulse",
        instruction: "Move away from the camera",
        emoji: "📏",
        completionMessage: "Excellent! You moved away from the camera!",
        isDistance: true,
        targetDistance: 50,
        distanceRange: 8
    }
];

let currentChallengeIndex = 0;
let isSystemReady = false;
// let challengeProgress = 0; // Unused
let challengeStartTime = 0;
const CHALLENGE_HOLD_TIME = 1000; // Hold for 1 second

// Create confetti elements
function createConfetti() {
    if (!confettiContainer) return;
    confettiContainer.innerHTML = '';
    const colors = ['#3a86ff', '#ff006e', '#ffbe0b', '#38b000', '#fb5607'];

    for (let i = 0; i < 100; i++) {
        const confetti = document.createElement('div');
        confetti.classList.add('confetti');
        confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
        confetti.style.left = Math.random() * 100 + 'vw';
        confetti.style.animationDelay = Math.random() * 3 + 's';
        confetti.style.animationDuration = Math.random() * 2 + 2 + 's';
        confetti.style.animation = 'fall ' + (Math.random() * 2 + 2) + 's linear forwards';
        confettiContainer.appendChild(confetti);
    }
}

async function createFaceLandmarker() {
    const filesetResolver = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
    );
    faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
        baseOptions: {
            modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
            delegate: "GPU"
        },
        outputFaceBlendshapes: true,
        runningMode,
        numFaces: 1
    });
}

createFaceLandmarker();

const video = document.getElementById("webcam") as HTMLVideoElement | null;
const canvasElement = document.getElementById("output_canvas") as HTMLCanvasElement | null;

function hasGetUserMedia() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

if (hasGetUserMedia()) {
    enableWebcamButton = document.getElementById("webcamButton");
    if (enableWebcamButton) {
        enableWebcamButton.addEventListener("click", enableCam);
    }
} else {
    console.warn("getUserMedia() is not supported by your browser");
}

// Check if face is fully visible in frame
function checkFaceVisibility(landmarks: any[]) {
    if (!landmarks || landmarks.length === 0 || !canvasElement) return false;

    const margin = 20; // Pixels margin from canvas edges
    const canvasWidth = canvasElement.width;
    const canvasHeight = canvasElement.height;

    for (const pointIndex of FACE_BOUNDARY_LANDMARKS) {
        if (pointIndex < landmarks.length) {
            const point = landmarks[pointIndex];
            const x = point.x * canvasWidth;
            const y = point.y * canvasHeight;

            // Check if point is within canvas bounds with margin
            if (x < margin || x > canvasWidth - margin ||
                y < margin || y > canvasHeight - margin) {
                return false;
            }
        }
    }
    return true;
}

// Calculate distance based on iris width
function calculateDistance(landmarks: any[]) {
    if (!landmarks || landmarks.length === 0 || !canvasElement) return 0;

    const leftIrisLandmarks = [
        468, 469, 470, 471, 472
    ];

    let irisLeftMinX = -1;
    let irisLeftMaxX = -1;

    for (const pointIndex of leftIrisLandmarks) {
        if (pointIndex < landmarks.length) {
            const point = landmarks[pointIndex];
            const x = point.x * canvasElement.width;

            if (irisLeftMinX === -1 || x < irisLeftMinX) {
                irisLeftMinX = x;
            }
            if (irisLeftMaxX === -1 || x > irisLeftMaxX) {
                irisLeftMaxX = x;
            }
        }
    }

    if (irisLeftMinX !== -1 && irisLeftMaxX !== -1) {
        const dx = irisLeftMaxX - irisLeftMinX;
        const fx = Math.min(canvasElement.width, canvasElement.height) * NORMALIZED_FOCAL_X;
        const distance = (fx * (IRIS_WIDTH_MM / dx)) / 10.0;
        return Math.max(0, distance);
    }

    return 0;
}

// Show completion overlay with animations
function showCompletionOverlay(challenge: Challenge) {
    if (completeTitle) completeTitle.textContent = `Challenge ${currentChallengeIndex + 1} Completed!`;
    if (completeEmoji) completeEmoji.textContent = challenge.emoji;
    if (completeMessage) completeMessage.textContent = challenge.completionMessage;

    if (challengeCompleteOverlay) challengeCompleteOverlay.classList.add('show');
    createConfetti();

    if (currentChallengeIndex < challenges.length - 1) {
        if (nextChallengeBtn) {
            nextChallengeBtn.textContent = "Next Challenge";
            nextChallengeBtn.onclick = () => {
                if (challengeCompleteOverlay) challengeCompleteOverlay.classList.remove('show');
                currentChallengeIndex++;
                startChallenge();
                setTimeout(() => {
                    if (confettiContainer) confettiContainer.innerHTML = '';
                }, 300);
            };
        }
    } else {
        if (nextChallengeBtn) {
            nextChallengeBtn.textContent = "Finish";
            nextChallengeBtn.onclick = () => {
                if (challengeCompleteOverlay) challengeCompleteOverlay.classList.remove('show');
                currentChallengeIndex = 0;
                resetProgressSteps();
                if (instructionText) instructionText.innerText = "All challenges completed!";
                if (visualCue) {
                    visualCue.innerText = "🏆";
                    visualCue.classList.remove(...visualCue.classList);
                    visualCue.classList.add("celebrate");
                }
                setTimeout(() => {
                    if (confettiContainer) confettiContainer.innerHTML = '';
                }, 300);
            };
        }
    }
}

function enableCam() {
    if (!faceLandmarker) {
        console.log("Wait! faceLandmarker not loaded yet.");
        return;
    }

    if (webcamRunning === true) {
        webcamRunning = false;
        if (enableWebcamButton) enableWebcamButton.innerText = "Start Challenge";
    } else {
        webcamRunning = true;
        if (enableWebcamButton) {
            enableWebcamButton.classList.add("hidden");
            enableWebcamButton.innerText = "Stop Challenge";
        }

        const constraints = { video: true };
        navigator.mediaDevices.getUserMedia(constraints).then((stream) => {
            if (video) {
                video.srcObject = stream;
                video.addEventListener("loadeddata", predictWebcam);
                video.classList.remove('hidden');
            }
            if (loadingMessage) loadingMessage.classList.remove("hidden");
            if (placeholder) placeholder.classList.add('hidden');
        });
    }
}

function updateProgressStep(index: number, status: string) {
    progressSteps.forEach((step, i) => {
        step.classList.remove('active');
        if (i < index) {
            step.classList.add('completed');
        } else if (i === index) {
            step.classList.add(status);
        }
    });
}

function resetProgressSteps() {
    progressSteps.forEach((step, i) => {
        step.classList.remove('active', 'completed');
        if (i === 0) {
            step.classList.add('active');
        }
    });
}

function startChallenge() {
    if (currentChallengeIndex < challenges.length) {
        const currentChallenge = challenges[currentChallengeIndex];
        // challengeProgress = 0;
        challengeStartTime = 0;

        updateProgressStep(currentChallengeIndex, 'active');
        if (instructionText) instructionText.innerText = `Challenge ${currentChallengeIndex + 1}: ${currentChallenge.instruction}`;
        if (visualCue) {
            visualCue.innerText = currentChallenge.cue;
            visualCue.classList.remove(...visualCue.classList);
            visualCue.classList.add(currentChallenge.animation);
        }

        if (challengeInstructions) challengeInstructions.classList.remove("hidden");
        if (loadingMessage) loadingMessage.classList.add("hidden");

        if (progressIndicator) {
            progressIndicator.style.background = 'conic-gradient(#3a86ff 0deg, #e9ecef 0deg)';
            progressIndicator.classList.add('active');
        }

        // Show/hide distance challenge info
        if (currentChallenge.isDistance) {
            if (distanceChallengeInfo) distanceChallengeInfo.classList.remove('hidden');
            if (distanceRange) distanceRange.textContent = `Target distance: ${currentChallenge.targetDistance}cm (±${currentChallenge.distanceRange}cm)`;
        } else {
            if (distanceChallengeInfo) distanceChallengeInfo.classList.add('hidden');
        }
    }
}

let lastVideoTime = -1;
let results: any = undefined;

// let drawingUtils: DrawingUtils | undefined; // Unused
// Block removed (unused drawingUtils)


async function predictWebcam() {
    if (!video || !canvasElement || !faceLandmarker) return;

    const canvasCtx = canvasElement.getContext("2d");
    if (!canvasCtx) return;

    const radio = video.videoHeight / video.videoWidth;
    video.style.width = videoWidth + "px";
    video.style.height = videoWidth * radio + "px";
    canvasElement.style.width = videoWidth + "px";
    canvasElement.style.height = videoWidth * radio + "px";
    canvasElement.width = video.videoWidth;
    canvasElement.height = video.videoHeight;

    if (runningMode === "IMAGE") {
        runningMode = "VIDEO";
        await faceLandmarker.setOptions({ runningMode: runningMode });
    }

    let startTimeMs = performance.now();
    if (lastVideoTime !== video.currentTime) {
        lastVideoTime = video.currentTime;
        results = faceLandmarker.detectForVideo(video, startTimeMs);
    }

    if (results.faceLandmarks && results.faceLandmarks.length > 0) {
        // Check face visibility first
        isFaceVisible = checkFaceVisibility(results.faceLandmarks[0]);

        // Calculate and display distance
        currentDistance = calculateDistance(results.faceLandmarks[0]);
        if (distanceDisplay) distanceDisplay.textContent = `Distance: ${currentDistance.toFixed(1)} cm`;

        // Draw on canvas
        canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);

        // Draw distance
        canvasCtx.fillStyle = "red";
        canvasCtx.font = "20px Arial";
        canvasCtx.fillText(`${currentDistance.toFixed(1)} cm`, canvasElement.width * 0.75, 30);

        // Draw face visibility status
        canvasCtx.fillStyle = isFaceVisible ? "green" : "orange";
        canvasCtx.font = "16px Arial";
        canvasCtx.fillText(isFaceVisible ? "Face Visible ✓" : "Position Face Properly", 10, 30);

        // Update face visibility status in UI
        if (isFaceVisible) {
            if (faceVisibilityStatus) {
                faceVisibilityStatus.className = 'face-visibility-status face-visible';
                faceVisibilityStatus.textContent = '✓ Face is properly positioned';
            }
        } else {
            if (faceVisibilityStatus) {
                faceVisibilityStatus.className = 'face-visibility-status face-not-visible';
                faceVisibilityStatus.textContent = '⚠ Position your face fully within the frame';
            }
        }

        if (currentDistance > 50) {
            if (faceCameraVisibilityDistanceStatus) {
                faceCameraVisibilityDistanceStatus.className = 'face-visibility-status face-not-visible';
                faceCameraVisibilityDistanceStatus.textContent = '⚠ Position your face closer to the camera';
            }
        } else {
            if (faceCameraVisibilityDistanceStatus) {
                faceCameraVisibilityDistanceStatus.className = 'face-visibility-status face-not-visible';
                faceCameraVisibilityDistanceStatus.textContent = '✓ Face is properly positioned near Camera.';
            }
        }



        // Draw face boundary landmarks for debugging (optional)
        if (isFaceVisible) {
            canvasCtx.fillStyle = "blue";
            for (const pointIndex of FACE_BOUNDARY_LANDMARKS) {
                if (pointIndex < results.faceLandmarks[0].length) {
                    const point = results.faceLandmarks[0][pointIndex];
                    const x = point.x * canvasElement.width;
                    const y = point.y * canvasElement.height;
                    canvasCtx.beginPath();
                    canvasCtx.arc(x, y, 2, 0, 2 * Math.PI);
                    canvasCtx.fill();
                }
            }
        }


    } else {
        isFaceVisible = false;
        if (faceVisibilityStatus) {
            faceVisibilityStatus.className = 'face-visibility-status face-not-visible';
            faceVisibilityStatus.textContent = '⚠ No face detected';
        }
    }

    if (results.faceBlendshapes) {
        if (videoBlendShapes) drawBlendShapes(videoBlendShapes, results.faceBlendshapes);

        if (!isSystemReady && results.faceBlendshapes.length > 0) {
            isSystemReady = true;
            startChallenge();
        }

        checkChallenge(results.faceBlendshapes);
    }

    if (webcamRunning === true) {
        window.requestAnimationFrame(predictWebcam);
    }
}

function drawBlendShapes(el: HTMLElement, blendShapes: any[]) {
    if (!blendShapes.length) {
        return;
    }

    let htmlMaker = "";
    blendShapes[0].categories
        .filter((shape: any) => challenges.map(c => c.key).includes(shape.categoryName))
        .map((shape: any) => {
            htmlMaker += `
                <li class="blend-shapes-item">
                  <span class="blend-shapes-label">${shape.displayName || shape.categoryName}</span>
                  <span class="blend-shapes-value" style="width: calc(${+shape.score * 100}% - 120px)">${(+shape.score).toFixed(4)}</span>
                </li>
              `;
        });

    el.innerHTML = htmlMaker;
}

function checkChallenge(blendShapes: any[]) {
    if (!blendShapes.length) return;

    const currentChallenge = challenges[currentChallengeIndex];
    if (!currentChallenge) return;

    let challengeMet = false;
    let progress = 0;

    // Only proceed with challenge if face is visible
    if (!isFaceVisible || currentDistance > 50) {
        challengeStartTime = 0;
        // Update progress indicator to show face positioning needed
        if (progressIndicator) progressIndicator.style.background = 'conic-gradient(#ffc107 0deg, #e9ecef 0deg)';
        return;
    }

    if (currentChallenge.isDistance) {
        // Distance challenge
        if (currentDistance > 0) {
            const targetDistance = currentChallenge.targetDistance || 0;
            const tolerance = currentChallenge.distanceRange || 0;
            const distance = Math.abs(currentDistance - targetDistance);

            if (distance <= tolerance) {
                challengeMet = true;
                progress = 1;
            } else {
                // Calculate progress based on how close we are
                const maxDistance = 100; // Maximum expected distance
                progress = Math.max(0, 1 - (distance / maxDistance));
            }
        }
    } else {
        // Regular blend shape challenge
        const shape = blendShapes[0].categories.find((c: any) => c.categoryName === currentChallenge.key);
        if (shape) {
            progress = Math.min(shape.score / currentChallenge.threshold, 1);
            challengeMet = shape.score >= currentChallenge.threshold;
        }
    }

    // Update progress indicator
    const rotation = progress * 360;
    if (progressIndicator) progressIndicator.style.background = `conic-gradient(#3a86ff ${rotation}deg, #e9ecef ${rotation}deg)`;
    // challengeProgress = progress;

    // Check if challenge is met and held for required time
    if (challengeMet) {
        if (challengeStartTime === 0) {
            challengeStartTime = Date.now();
        }

        const holdTime = Date.now() - challengeStartTime;
        const holdProgress = Math.min(holdTime / CHALLENGE_HOLD_TIME, 1);

        // Update progress indicator to show hold progress
        const holdRotation = holdProgress * 360;
        if (progressIndicator) progressIndicator.style.background = `conic-gradient(#28a745 ${holdRotation}deg, #3a86ff ${holdRotation}deg, #e9ecef ${holdRotation}deg)`;

        if (holdTime >= CHALLENGE_HOLD_TIME) {
            // Challenge completed
            updateProgressStep(currentChallengeIndex, 'completed');
            if (progressIndicator) progressIndicator.classList.remove('active');
            showCompletionOverlay(currentChallenge);
        }
    } else {
        challengeStartTime = 0;
    }
}

if (nextChallengeBtn) {
    nextChallengeBtn.addEventListener('click', () => {
        if (challengeCompleteOverlay) challengeCompleteOverlay.classList.remove('show');
        if (currentChallengeIndex < challenges.length - 1) {
            currentChallengeIndex++;
            startChallenge();
        } else {
            if (instructionText) instructionText.innerText = "All challenges completed!";
            if (visualCue) {
                visualCue.innerText = "🏆";
                visualCue.classList.add("celebrate");
            }
        }
    });
}
