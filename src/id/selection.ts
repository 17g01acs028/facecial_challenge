
const API_BASE_URL = 'http://127.0.0.1:5112';

// State
let countriesData: any[] = [];
let commonCardCodes: string[] = [];
const savedLanguage = sessionStorage.getItem('selectedLanguage') || 'en';
const translationCache: Record<string, string> = JSON.parse(sessionStorage.getItem('translationCache') || '{}');

// DOM Elements
const optionMenu = document.getElementById('optionMenu') as HTMLDivElement;
const cardOptionMenu = document.getElementById('cardOptionMenu') as HTMLDivElement;
const countryListDiv = document.getElementById('countryList') as HTMLDivElement;
const cardListDiv = document.getElementById('cardList') as HTMLDivElement;
const cardOptionTitle = document.getElementById('cardOptionTitle') as HTMLHeadingElement;

// Initialization
document.addEventListener('DOMContentLoaded', async () => {
    await translatePage(savedLanguage);

    try {
        // Load JS JSON (from public folder)
        const response = await fetch('/packages/js.json');
        if (!response.ok) throw new Error('Failed to load config');
        countriesData = await response.json();
    } catch (err) {
        alert('Failed to load country configuration.');
        return;
    }

    // Load common cards if needed (simulated or fetched)
    // For now assume all valid or simple check
    commonCardCodes = []; // Populate if necessary

    const selectedCountryStr = localStorage.getItem('selectedCountry');
    if (selectedCountryStr) {
        const selectedCountry = JSON.parse(selectedCountryStr);
        buildCardMenu(selectedCountry);
        optionMenu.style.display = 'none';
        cardOptionMenu.style.display = 'flex';
    } else {
        optionMenu.style.display = 'flex';
        cardOptionMenu.style.display = 'none';
        buildCountryList(countriesData);
    }

    // Search
    document.getElementById('searchCountry')?.addEventListener('keyup', function (this: HTMLInputElement) {
        const filter = this.value.trim().toUpperCase();
        let filtered = countriesData.filter(c => c.country_name.toUpperCase().includes(filter));
        filtered.sort((a, b) => a.country_name.localeCompare(b.country_name));
        buildCountryList(filtered);
    });

    // Back Buttons
    document.getElementById('backButtonCountry')?.addEventListener('click', () => {
        // Just go back to main menu or do nothing if root
        window.location.href = '/';
    });

    document.getElementById('backButtonCard')?.addEventListener('click', () => {
        localStorage.removeItem('selectedCountry');
        cardOptionMenu.style.display = 'none';
        optionMenu.style.display = 'flex';
        buildCountryList(countriesData);
    });
});

function buildCountryList(countries: any[]) {
    countryListDiv.innerHTML = "";
    countries.forEach(country => {
        const btn = document.createElement('button');
        btn.innerHTML = `<div class="country-text">${country.country_name}</div>`;
        btn.addEventListener('click', () => {
            handleCountrySelect(country);
        });
        countryListDiv.appendChild(btn);
    });
    translateDynamicContent(savedLanguage);
}

function handleCountrySelect(country: any) {
    // If only one card, auto-select? Logic from original
    // For simplicity, always show cards if multiple, or auto-scan if single
    // Replicating original logic roughly:
    if (country.cards && country.cards.length === 1 && country.cards[0].allcard && country.cards[0].allcard.length >= 1) {
        // Single card group
        const cardGroup = country.cards[0];
        const frontCard = cardGroup.allcard[0];
        const backCard = cardGroup.allcard.length === 2 ? cardGroup.allcard[1] : null;

        const selectedCardData = {
            country_code: country.country_code,
            card_code: frontCard.card_code,
            country: { ...country, cards: undefined }, // Minimal
            frontCard,
            backCard,
            requiresBack: !!backCard
        };

        localStorage.setItem('selectedCard', JSON.stringify(selectedCardData));
        localStorage.setItem('selectedCountry', JSON.stringify({ ...country, cards: undefined }));
        window.location.href = 'camera.html';
    } else {
        localStorage.setItem('selectedCountry', JSON.stringify({ ...country, cards: undefined }));
        buildCardMenu(country);
    }
}

function buildCardMenu(country: any) {
    optionMenu.style.display = 'none';
    cardListDiv.innerHTML = '';
    cardOptionTitle.setAttribute('data-translate', country.country_name);
    cardOptionTitle.textContent = country.country_name;

    if (country.cards && Array.isArray(country.cards)) {
        country.cards.forEach((cardGroup: any) => {
            if (cardGroup.allcard && cardGroup.allcard.length >= 1) {
                const frontCard = cardGroup.allcard[0];
                const backCard = cardGroup.allcard.length === 2 ? cardGroup.allcard[1] : null;
                const title = cardGroup.type;
                const btn = document.createElement('button');
                btn.innerHTML = `
                    <img class="card-option-img" src="data:image/jpeg;base64,${frontCard.card_img}" alt="${title}">
                    <span data-translate="${title}">${title}</span>
                `;
                btn.addEventListener('click', () => {
                    const selectedCardData = {
                        country_code: country.country_code,
                        card_code: frontCard.card_code,
                        country: country,
                        frontCard: frontCard,
                        backCard: backCard,
                        requiresBack: !!backCard
                    };
                    localStorage.setItem('selectedCard', JSON.stringify(selectedCardData));
                    window.location.href = 'camera.html';
                });
                cardListDiv.appendChild(btn);
            }
        });
    }
    cardOptionMenu.style.display = 'flex';
    translateDynamicContent(savedLanguage);
}

// Translation
async function translatePage(targetLang: string) {
    if (targetLang === 'en') return;

    const textsToTranslate: { text: string, element: Element, type: 'textContent' | 'placeholder' }[] = [];
    document.querySelectorAll('[data-translate]').forEach(element => {
        const text = element.getAttribute('data-translate');
        if (!text) return;
        const cacheKey = `${text}_${targetLang}`;
        if (translationCache[cacheKey]) {
            element.textContent = translationCache[cacheKey];
        } else {
            textsToTranslate.push({ text, element, type: 'textContent' });
        }
    });

    document.querySelectorAll('[data-translate-placeholder]').forEach(element => {
        const text = element.getAttribute('data-translate-placeholder');
        if (!text) return;
        const cacheKey = `${text}_${targetLang}`;
        if (translationCache[cacheKey]) {
            (element as HTMLInputElement).placeholder = translationCache[cacheKey];
        } else {
            textsToTranslate.push({ text, element, type: 'placeholder' });
        }
    });

    if (textsToTranslate.length > 0) {
        await processTranslations(textsToTranslate, targetLang);
    }
}

async function translateDynamicContent(targetLang: string) {
    if (targetLang === 'en') return;
    // Implementation similiar to above for dynamic elements
    const elements = document.querySelectorAll('.country-text, #cardList button span');
    const textsToTranslate: any[] = [];
    elements.forEach(el => {
        const text = el.textContent || '';
        const cacheKey = `${text}_${targetLang}`;
        if (translationCache[cacheKey]) {
            el.textContent = translationCache[cacheKey];
        } else if (text) {
            textsToTranslate.push({ text, element: el, type: 'textContent' });
        }
    });
    if (textsToTranslate.length > 0) {
        await processTranslations(textsToTranslate, targetLang);
    }
}

async function processTranslations(items: any[], targetLang: string) {
    try {
        const uniqueTexts = [...new Set(items.map(i => i.text))];
        const response = await fetch(`${API_BASE_URL}/translate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ texts: uniqueTexts, targetLang })
        });
        const data = await response.json();
        if (data.translatedTexts) {
            items.forEach(item => {
                const index = uniqueTexts.indexOf(item.text);
                if (index !== -1) {
                    const trans = data.translatedTexts[index];
                    if (trans) {
                        if (item.type === 'textContent') item.element.textContent = trans;
                        else item.element.placeholder = trans;
                        translationCache[`${item.text}_${targetLang}`] = trans;
                    }
                }
            });
            sessionStorage.setItem('translationCache', JSON.stringify(translationCache));
        }
    } catch (e) {
        console.error("Translation fail", e);
    }
}
