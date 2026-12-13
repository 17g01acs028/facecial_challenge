// Mock API Implementation
// Replaces face-api.js with server-side calls (mocked for now)

export interface LivenessResult {
    score: number;
    probability: number; // 0-1
    message: string;
}

export interface MatchResult {
    score: number; // 0-1 similarity? Or distance? User image shows score: 0.86... usually similiarity.
    // User image shows "score": 37.06 for liveliness? Wait.
    // Liveness image: "score": 37.06, "probability": 0.37
    // Match image: "score": 0.8619 (typically 1.0 is match, 0 is no match)
    match: boolean;
}

export class FaceVerifier {
    private referenceImage: string | null = null; // Base64
    private livenessUrl: string = 'https://localhost:8000/upload.php'; // Default
    private matchUrl: string = 'http://localhost:6060/api.php'; // Default

    constructor(config?: { liveness?: string, match?: string }) {
        if (config?.liveness) this.livenessUrl = config.liveness;
        if (config?.match) this.matchUrl = config.match;
    }

    public async loadModels() {
        // No local models to load anymore
        return Promise.resolve();
    }

    private dataURItoBlob(dataURI: string): Blob {
        const split = dataURI.split(',');
        const byteString = atob(split[1]);
        const mimeString = split[0].split(':')[1].split(';')[0];
        const ab = new ArrayBuffer(byteString.length);
        const ia = new Uint8Array(ab);
        for (let i = 0; i < byteString.length; i++) {
            ia[i] = byteString.charCodeAt(i);
        }
        return new Blob([ab], { type: mimeString });
    }

    public async checkLiveness(imageBase64: string): Promise<{ live: boolean, score?: number, error?: string }> {
        console.log(`Checking Liveness at ${this.livenessUrl}`);

        try {
            const formData = new FormData();

            // 1. Send as File (Blob)
            const blob = this.dataURItoBlob(imageBase64);
            formData.append('scan_image_file', blob, 'liveness.jpg');

            // 2. Send as Clean Base64 (fallback)
            const cleanBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, "");
            formData.append('imagebase64', cleanBase64);

            // 3. Bypass Camera Injection Check (required for web/dev uploads)
            formData.append('camerainjection', 'false');

            const response = await fetch(this.livenessUrl, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                console.error("Liveness API Status:", response.status, response.statusText);
                return { live: false, error: `API Error: ${response.statusText}` };
            }

            const data = await response.json();
            console.log("Liveness API Response:", data);

            let score: number | undefined;
            if (typeof data.score === 'number') score = data.score;
            else if (data.data && typeof data.data.score === 'number') score = data.data.score;

            if (score === undefined) {
                console.warn("Liveness API returned no score:", data);
                return { live: false, error: data.Message || "No Score Returned" };
            }

            let normalizedScore = score;
            if (score > 1) normalizedScore = score / 100;

            const isLive = normalizedScore > 0.55;
            console.log(`Liveness Score: ${normalizedScore.toFixed(2)} (Threshold: 0.55) -> ${isLive ? 'LIVE' : 'SPOOF'}`); // LOG

            return { live: isLive, score: normalizedScore };

        } catch (e) {
            console.error("Liveness Connection Error:", e);
            return { live: false, error: "Connection Failed" };
        }
    }

    public async matchFace(currentImageBase64: string): Promise<boolean> {
        if (!this.referenceImage) return true; // No reference yet

        // Real API Call
        try {
            const formData = new FormData();

            // Image 1 (Reference)
            const blob1 = this.dataURItoBlob(this.referenceImage);
            const clean1 = this.referenceImage.replace(/^data:image\/\w+;base64,/, "");
            formData.append('image1', blob1, 'ref.jpg');
            formData.append('image1base64', clean1);

            // Image 2 (Current)
            const blob2 = this.dataURItoBlob(currentImageBase64);
            const clean2 = currentImageBase64.replace(/^data:image\/\w+;base64,/, "");
            formData.append('image2', blob2, 'current.jpg');
            formData.append('image2base64', clean2);

            console.log(`Sending Match Request to ${this.matchUrl}`);
            const response = await fetch(this.matchUrl, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                console.error("Match API Error Status:", response.status, response.statusText);
                try {
                    const text = await response.text();
                    console.error("Match API Error Body:", text);
                } catch (e) { console.error("Could not read error body"); }
                return false;
            }

            const data = await response.json();
            console.log("Match API Full Response:", JSON.stringify(data, null, 2));

            let score = 0;
            if (data.response && typeof data.response.score === 'number') {
                score = data.response.score;
            } else if (typeof data.score === 'number') {
                score = data.score;
            } else if (typeof data.match_score === 'number') {
                score = data.match_score;
            }

            console.log(`Calculated Match Score: ${score} (Threshold: 0.6)`);

            // Threshold: typically 0.6 for similarity
            return score > 0.6;

        } catch (e) {
            console.error("Match Context Error/Exception:", e);
            return false;
        }
    }

    public setReferenceImage(imageBase64: string) {
        this.referenceImage = imageBase64;
        sessionStorage.setItem('fc_reference_image', imageBase64);
    }

    public hasReferenceImage(): boolean {
        return !!this.referenceImage;
    }

    public loadSession(): boolean {
        const stored = sessionStorage.getItem('fc_reference_image');
        if (stored) {
            this.referenceImage = stored;
            return true;
        }
        return false;
    }

    public clearSession() {
        this.referenceImage = null;
        sessionStorage.removeItem('fc_reference_image');
    }
}
