
declare global {
    interface Window {
        cv: any;
        cvLoaded: boolean;
    }
}

const API_BASE_URL = 'http://127.0.0.1:5112';

// State
let frontStream: MediaStream | null = null;
let backStream: MediaStream | null = null;
let currentSide: 'front' | 'back' = 'front';
let countriesData: any;
let selectedCountry: any;
let currentCardCode: string;
let requiresBack: boolean = false;
let frontApiData: any = null;
let frontApiDataPromise: Promise<any> | null = null;
let frontScanned = false;
let backScanned = false;
let cameraMode: 'auto' | 'manual' = 'auto'; // default auto

// CV Objects
let frontTemplateMat: any = null;
let backTemplateMat: any = null;
let frontPartTemplateMat: any = null;
let backPartTemplateMat: any = null;
let currentMainThreshold = 0.50;
let currentPartThreshold = 0.50;

// Elements
const video = document.getElementById('video') as HTMLVideoElement;
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const instructionText = document.getElementById('instructionText') as HTMLDivElement;
const topInstructionText = document.getElementById('topInstructionText') as HTMLDivElement;
const captureContainer = document.getElementById('captureMethodContainer') as HTMLDivElement;
const captureBtn = document.getElementById('captureBtn') as HTMLButtonElement;
const loadingAnim = document.getElementById('loadingAnimation') as HTMLDivElement;

// Init
document.addEventListener('DOMContentLoaded', async () => {
    // Load state from Selection
    const cardDataStr = localStorage.getItem('selectedCard');
    if (!cardDataStr) {
        window.location.href = 'selection.html';
        return;
    }
    const cardData = JSON.parse(cardDataStr);
    selectedCountry = cardData.country;
    currentCardCode = cardData.card_code;
    requiresBack = cardData.requiresBack;

    // Set thresholds based on card code (ported logic)
    if (['CLMIDN', 'CLMID'].includes(currentCardCode)) { currentMainThreshold = 0.10; currentPartThreshold = 0.10; }
    if (['COLPAF', 'CLMDL', 'COLCIF'].includes(currentCardCode)) { currentMainThreshold = 0.08; currentPartThreshold = 0.08; }

    // Init Logic
    if (window.cvLoaded) {
        initCV(cardData);
    } else {
        // Wait for CV
        const checkCv = setInterval(() => {
            if (window.cv) {
                clearInterval(checkCv);
                initCV(cardData);
            }
        }, 100);
    }

    // Events
    document.getElementById('backButton')?.addEventListener('click', () => {
        stopAllStreams();
        window.location.href = 'selection.html';
    });

    captureBtn.addEventListener('click', () => manualCapture());
});

async function initCV(cardData: any) {
    if (!window.cv) {
        alert('OpenCV failed to load');
        return;
    }

    // Preload Cascade if we were doing face detection here, but we rely on template match primarily
    // Load Template Images
    if (cardData.frontCard && cardData.frontCard.card_img) {
        frontTemplateMat = await loadMatFromBase64(cardData.frontCard.card_img);
        // Create part template (top 15% or similar)
        let partHeight = Math.round(frontTemplateMat.rows * 0.15);
        frontPartTemplateMat = frontTemplateMat.roi(new window.cv.Rect(0, 0, frontTemplateMat.cols, partHeight));
    }

    if (cardData.backCard && cardData.backCard.card_img) {
        backTemplateMat = await loadMatFromBase64(cardData.backCard.card_img);
        let partHeight = Math.round(backTemplateMat.rows * 0.35);
        backPartTemplateMat = backTemplateMat.roi(new window.cv.Rect(0, 0, backTemplateMat.cols, partHeight));
    }

    startCamera('front');

    // Show manual capture after 5s
    setTimeout(() => {
        captureContainer.style.display = 'flex';
    }, 5000);
}

async function loadMatFromBase64(b64: string): Promise<any> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.src = "data:image/jpeg;base64," + b64;
        img.onload = () => {
            const mat = window.cv.imread(img);
            resolve(mat);
        };
        img.onerror = reject;
    });
}

async function startCamera(side: 'front' | 'back') {
    currentSide = side;
    topInstructionText.textContent = side === 'front' ? "Scan Front Side" : "Scan Back Side";

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 1920 },
                height: { ideal: 1080 },
                facingMode: 'environment'
            }
        });

        video.srcObject = stream;
        video.onloadedmetadata = () => {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            if (side === 'front') frontStream = stream;
            else backStream = stream;

            requestAnimationFrame(processFrame);
        };
    } catch (e) {
        console.error("Camera Error", e);
        alert("Camera access denied or error: " + e);
    }
}

let lastProcessTime = 0;
const processingInterval = 100;

function processFrame(timestamp: number) {
    if (currentSide === 'front' && (frontScanned || !frontStream?.active)) return;
    if (currentSide === 'back' && (backScanned || !backStream?.active)) return;

    if (timestamp - lastProcessTime >= processingInterval) {
        lastProcessTime = timestamp;

        if (video.videoWidth === 0) { requestAnimationFrame(processFrame); return; }

        // Crop logic
        const scanFrame = document.querySelector('.scan-frame') as HTMLDivElement;
        const videoRect = video.getBoundingClientRect();
        const frameRect = scanFrame.getBoundingClientRect();

        const scaleX = video.videoWidth / videoRect.width;
        const scaleY = video.videoHeight / videoRect.height;
        const cropX = (frameRect.left - videoRect.left) * scaleX;
        const cropY = (frameRect.top - videoRect.top) * scaleY;
        const cropWidth = frameRect.width * scaleX;
        const cropHeight = frameRect.height * scaleY;

        if (cropWidth > 0 && cropHeight > 0) {
            const innerCanvas = document.createElement('canvas');
            innerCanvas.width = cropWidth;
            innerCanvas.height = cropHeight;
            const ctx = innerCanvas.getContext('2d')!;
            ctx.drawImage(video, cropX, cropY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);

            try {
                const croppedMat = window.cv.imread(innerCanvas);
                const templateMat = currentSide === 'front' ? frontTemplateMat : backTemplateMat;
                const partTemplate = currentSide === 'front' ? frontPartTemplateMat : backPartTemplateMat;

                if (templateMat) {
                    const mainMatch = multiScaleTemplateMatch(croppedMat, templateMat);

                    if (mainMatch.maxVal >= currentMainThreshold) {
                        const partMatch = multiScaleTemplateMatch(croppedMat, partTemplate);
                        if (partMatch.maxVal >= currentPartThreshold) {
                            // Match found
                            if (currentSide === 'front') {
                                frontScanned = true;
                                captureSuccess(innerCanvas, mainMatch, partMatch);
                            } else {
                                backScanned = true;
                                captureSuccess(innerCanvas, mainMatch, partMatch);
                            }
                        }
                    }
                }
                croppedMat.delete();
            } catch (e) {
                console.error("CV Error", e);
            }
        }
    }
    requestAnimationFrame(processFrame);
}

function captureSuccess(canvas: HTMLCanvasElement, mainMatch: any, partMatch: any) {
    loadingAnim.style.display = 'flex';

    // Set preview
    const previewId = currentSide === 'front' ? 'frontPreview' : 'backPreview';
    const previewEl = document.getElementById(previewId) as HTMLDivElement;
    previewEl.style.display = 'block';
    previewEl.style.backgroundImage = `url(${canvas.toDataURL()})`;

    if (currentSide === 'front') {
        // Send front
        frontApiDataPromise = sendFrame(canvas, { mainMatch, partMatch });

        if (requiresBack) {
            loadingAnim.style.display = 'none'; // Continue immediately
            stopAllStreams();
            startCamera('back');
        } else {
            frontApiDataPromise.then(data => {
                sessionStorage.setItem("apiResponse", JSON.stringify({ frontResponseData: data }));
                window.location.href = 'response.html';
            }).catch(handleError);
        }
    } else {
        // Send back
        const backPromise = sendFrame(canvas, { mainMatch, partMatch });

        Promise.all([frontApiDataPromise, backPromise]).then(([frontData, backData]) => {
            sessionStorage.setItem("apiResponse", JSON.stringify({ front: frontData, back: backData }));
            window.location.href = 'response.html';
        }).catch(handleError);
    }
}

async function manualCapture() {
    loadingAnim.style.display = 'flex';
    // Simplified: Just capture current frame without match check (or basic check)
    // For robust manual, we just send whatever is in the frame.
    // Re-use logic: crop logic needs to run once.

    const scanFrame = document.querySelector('.scan-frame') as HTMLDivElement;
    const videoRect = video.getBoundingClientRect();
    const frameRect = scanFrame.getBoundingClientRect();

    const scaleX = video.videoWidth / videoRect.width;
    const scaleY = video.videoHeight / videoRect.height;
    const cropX = (frameRect.left - videoRect.left) * scaleX;
    const cropY = (frameRect.top - videoRect.top) * scaleY;
    const cropWidth = frameRect.width * scaleX;
    const cropHeight = frameRect.height * scaleY;

    const innerCanvas = document.createElement('canvas');
    innerCanvas.width = cropWidth;
    innerCanvas.height = cropHeight;
    const ctx = innerCanvas.getContext('2d')!;
    ctx.drawImage(video, cropX, cropY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);

    // Just mimic success
    const mockMatch = { maxVal: 1.0 };
    if (currentSide === 'front') {
        frontScanned = true;
        captureSuccess(innerCanvas, mockMatch, mockMatch);
    } else {
        backScanned = true;
        captureSuccess(innerCanvas, mockMatch, mockMatch);
    }
}

function multiScaleTemplateMatch(img: any, templ: any) {
    let maxVal = 0;

    // Safety check
    if (!img || !templ || img.cols === 0 || img.rows === 0 || templ.cols === 0 || templ.rows === 0) {
        return { maxVal: 0 };
    }

    try {
        // Convert to grayscale for speed and robustness
        const imgGray = new window.cv.Mat();
        const templGray = new window.cv.Mat();

        // Handle channel differences if any (usually inputs are RGBA from canvas/imread)
        if (img.channels() === 3 || img.channels() === 4) window.cv.cvtColor(img, imgGray, window.cv.COLOR_RGBA2GRAY);
        else img.copyTo(imgGray);

        if (templ.channels() === 3 || templ.channels() === 4) window.cv.cvtColor(templ, templGray, window.cv.COLOR_RGBA2GRAY);
        else templ.copyTo(templGray);

        // Define scales relative to the capture frame (img)
        // We assume the ID card fills a significant portion of the frame (50% to 100% width)
        const scales = [0.6, 0.7, 0.8, 0.9, 1.0];

        for (let scale of scales) {
            // Target width for the template
            let targetWidth = Math.round(imgGray.cols * scale);
            let aspectRatio = templGray.rows / templGray.cols;
            let targetHeight = Math.round(targetWidth * aspectRatio);

            // If dimensions are invalid or bigger than image, skip
            if (targetWidth > imgGray.cols || targetHeight > imgGray.rows || targetWidth <= 0 || targetHeight <= 0) continue;

            let dsize = new window.cv.Size(targetWidth, targetHeight);
            let resizedTempl = new window.cv.Mat();
            window.cv.resize(templGray, resizedTempl, dsize, 0, 0, window.cv.INTER_AREA);

            let result = new window.cv.Mat();
            let mask = new window.cv.Mat(); // empty mask

            try {
                window.cv.matchTemplate(imgGray, resizedTempl, result, window.cv.TM_CCOEFF_NORMED, mask);
                let minMax = window.cv.minMaxLoc(result, mask);
                if (minMax.maxVal > maxVal) {
                    maxVal = minMax.maxVal;
                }
            } catch (e) {
                // Ignore specific scale errors
            } finally {
                result.delete();
                mask.delete();
                resizedTempl.delete();
            }
        }

        imgGray.delete();
        templGray.delete();
        return { maxVal };

    } catch (e) {
        console.error("MultiScale Error", e);
        return { maxVal: 0 };
    }
}

async function sendFrame(canvas: HTMLCanvasElement, matchData: any) {
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob(b => resolve(b!), 'image/jpeg'));
    const formData = new FormData();
    formData.append('image', blob, 'capture.jpg');
    formData.append('country_code', selectedCountry.country_code);
    formData.append('card_code', currentCardCode);

    const res = await fetch(API_BASE_URL, {
        method: 'POST',
        body: formData
    });
    if (!res.ok) throw new Error('API Error ' + res.status);
    return res.json();
}

function stopAllStreams() {
    if (frontStream) frontStream.getTracks().forEach(t => t.stop());
    if (backStream) backStream.getTracks().forEach(t => t.stop());
}

function handleError(e: any) {
    loadingAnim.style.display = 'none';
    alert("Error: " + e.message);
    window.location.reload();
}
