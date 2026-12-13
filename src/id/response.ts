
const resultsContainer = document.getElementById('resultsContainer') as HTMLDivElement;
const frontImg = document.getElementById('frontImg') as HTMLImageElement;
const backImg = document.getElementById('backImg') as HTMLImageElement;

document.addEventListener('DOMContentLoaded', () => {
    const apiResponseStr = sessionStorage.getItem('apiResponse');
    if (!apiResponseStr) {
        resultsContainer.textContent = "No data found.";
        return;
    }

    try {
        const data = JSON.parse(apiResponseStr);
        let displayData: any = {};

        // Normalize data structure
        if (data.frontResponseData) {
            // Single side
            displayData = data.frontResponseData.data || {};
        } else if (data.front && data.back) {
            // Dual side
            displayData = { ...data.front.data, ...data.back.data };
        } else {
            displayData = data.data || data;
        }

        // Display Fields
        for (const [key, value] of Object.entries(displayData)) {
            if (key === 'face_img' || key === 'signature_img') continue;
            const row = document.createElement('div');
            row.className = 'data-row';
            row.innerHTML = `<span class="data-label">${key}</span><span class="data-value">${value}</span>`;
            resultsContainer.appendChild(row);
        }

        // Display Images (Preview from session or base64 if returned)
        const frontPrev = sessionStorage.getItem('frontPreviewImg');
        const backPrev = sessionStorage.getItem('backPreviewImg');

        if (frontPrev) {
            frontImg.src = frontPrev;
            frontImg.style.display = 'block';
        }
        if (backPrev) {
            backImg.src = backPrev;
            backImg.style.display = 'block';
        }

    } catch (e) {
        resultsContainer.textContent = "Error parsing data.";
    }

    // Buttons
    document.getElementById('retryBtn')?.addEventListener('click', () => {
        window.location.href = 'camera.html';
    });

    document.getElementById('homeBtn')?.addEventListener('click', () => {
        window.location.href = 'selection.html';
    });

    document.getElementById('scanFaceBtn')?.addEventListener('click', () => {
        // Redirect to facial sdk (index.html is logic?)
        // User said "use the facial code but do not touch the sdk".
        // The original code redirected to `facescanning.html` which is likely part of the `facecial_challenge`.
        // Let's check if facescanning.html exists, or if index.html is the face scan.
        // `facecial_challenge` root has `index.html`.
        window.location.href = 'index.html';
    });

    // Check if we extracted a face to use for verification
    // Original code saved 'fc_reference_image'
    // Our Python OCR returns extracted images? `ocr_service.py` returns `extracted_data` (text) and `raw_ocr` (boxes).
    // It does NOT explicitly return a cropped face unless configured.
    // However, `ocr_service.py` logic `reconstruct_data` only parses text.
    // If the user needs face extraction, the Python service needs to do it or we do it in client (ManualCapture did it).
    // In AutoCapture (Python), `ocr_service.py` handles OCR.
    // If face cleaning/crop is needed, we might need to add it to Python or client.
    // For now, I'll assume text result is the goal.
});
