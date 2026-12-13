import './style1.css';
import { FacialChallengeSDK } from './sdk/FacialChallengeSDK';

document.addEventListener('DOMContentLoaded', async () => {
    const app = document.querySelector<HTMLDivElement>('#app')!;

    // Create a specific container for the SDK
    app.innerHTML = `
        <div style="position: relative; width: 100vw; height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #f0f0f0;">
            <div id="start-view" style="text-align: center;">
                <h1>Facial Verification Demo</h1>
                <p style="margin-bottom: 20px;">Click below to start the verification process.</p>
                <button id="start-btn" style="padding: 15px 30px; font-size: 1.2rem; background: #007bff; color: white; border: none; border-radius: 8px; cursor: pointer;">
                    Start Validation
                </button>
            </div>
            
            <div id="sdk-wrapper" style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: none;">
                <div id="sdk-container"></div>
                <button id="custom-close-btn" style="position: absolute; top: 10px; right: 10px; z-index: 1000; padding: 10px; background: red; color: white; border: none; cursor: pointer;">
                    Close SDK
                </button>
            </div>
        </div>
    `;

    const sdk = new FacialChallengeSDK('sdk-container', {
        challenges: {
            count: 5,
            timeout: 20,
            thresholds: {
                "Look Left": 0.9,
                "Look Right": 0.9
            }
        },
        verification: {
            enabled: true,
            threshold: 0.6
        },
        debug: true, // Enable debug mode (shows mesh and logs)
        api: {
            liveness: 'http://localhost:7070/upload.php',
            match: 'http://localhost:1010/api.php'
        },
        // Example: Customize UI Colors
        styles: {
            primaryColor: 'green', // Example Blue
            bgColor: 'transparent',      // Light Gray
            textColor: '#000000'
        },
        onComplete: (result) => {
            console.log("Challenge Complete:", result);
            app.innerHTML = `
                <div style="text-align: center; padding: 2rem; font-family: sans-serif;">
                    <h1>Success! 🎉</h1>
                    <img src="${result.image}" style="max-width: 100%; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                    <p>Verification completed at ${new Date(result.timestamp).toLocaleString()}</p>
                    <button onclick="location.reload()" style="padding: 10px 20px; margin-top: 20px; cursor: pointer;">Restart</button>
                </div>
            `;
        }
    });

    // Bind Start Button
    document.getElementById('start-btn')?.addEventListener('click', async () => {
        document.getElementById('start-view')!.style.display = 'none';
        document.getElementById('sdk-wrapper')!.style.display = 'block';

        // Initialize SDK only on click
        try {
            await sdk.initialize();
        } catch (e) {
            console.error("Failed to initialize SDK:", e);
            alert("Failed to start SDK. See console for details.");
            location.reload();
        }
    });

    // Bind Custom Close Button
    document.getElementById('custom-close-btn')?.addEventListener('click', () => {
        sdk.stop();
        app.innerHTML = `
            <div style="text-align: center; padding: 2rem;">
                <h1>SDK Closed by User</h1>
                <button onclick="location.reload()" style="padding: 10px 20px; margin-top: 20px; cursor: pointer;">Restart</button>
            </div>
        `;
    });
});