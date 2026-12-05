// ============ الإعدادات ============
// رابط الـ Worker (الوسيط) اللي يخبّي مفتاح Groq
const API_URL = "https://abu-ammar-quiz-api.temoonajaf.workers.dev";
const GROQ_MODEL = "qwen/qwen3.8-27b";
const FETCH_TIMEOUT_MS = 20000;

const categories = {
    world: { id: "world", title: "عواصم وثقافة عالمية", icon: "fa-globe-americas", prompt: "عواصم دول العالم، المعالم الكبرى، والجغرافيا العالمية." },
    iraq: { id: "iraq", title: "تاريخ ومعالم العراق", icon: "fa-map-location-dot", prompt: "تاريخ العراق الأصيل، الآثار العراقية، معالم المحافظات، بغداد، والشخصيات البارزة." },
    arab: { id: "arab", title: "تاريخ وتراث عربي", icon: "fa-landmark", prompt: "التاريخ العربي، الدول العربية، عواصمها، والأحداث التاريخية في الشرق الأوسط." },
    sport: { id: "sport", title: "الرياضة العربية والعالمية", icon: "fa-futbol", prompt: "بطولات كرة القدم، كأس العالم، كأس آسيا، الأندية، وأبرز اللاعبين." },
    general: { id: "general", title: "معلومات عامة دقيقة", icon: "fa-brain", prompt: "معلومات عامة، علوم، جغرافيا، وحقائق علمية ودينية قطعية." }
};

let currentCat = '';
let currentLevel = 'easy';
let countdown;
let activePool = [];
let session = 0;
const TIME_LIMIT = 7;
const dashArray = 283;

// ============ منع التكرار (يتخزن بالمتصفح حتى لو انغلق) ============
const USED_KEY = "quiz_used_v1";
function loadUsed() {
    try { return JSON.parse(localStorage.getItem(USED_KEY)) || {}; } catch (e) { return {}; }
}
function saveUsed(u) {
    try { localStorage.setItem(USED_KEY, JSON.stringify(u)); } catch (e) {}
}
let usedQ = loadUsed();
function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
function isUsed(cat, q) { return (usedQ[cat] || []).includes(norm(q)); }
function markUsed(cat, q) {
    usedQ[cat] = usedQ[cat] || [];
    usedQ[cat].push(norm(q));
    if (usedQ[cat].length > 300) usedQ[cat] = usedQ[cat].slice(-300);
    saveUsed(usedQ);
}
function recentUsed(cat, n = 40) { return (usedQ[cat] || []).slice(-n); }

const homeScreen = document.getElementById('homeScreen');
const categoriesScreen = document.getElementById('categoriesScreen');
const questionScreen = document.getElementById('questionScreen');

// بناء واجهة الأقسام
const grid = document.getElementById('categoriesGrid');
if (grid) {
    for (let key in categories) {
        const cat = categories[key];
        grid.innerHTML += `
            <div class="cat-card" onclick="selectCategory('${cat.id}')">
                <i class="fas ${cat.icon}"></i>
                <h3>${cat.title}</h3>
            </div>`;
    }
}

function switchScreen(hideEl, showEl) {
    if (typeof gsap !== "undefined") {
        gsap.to(hideEl, { opacity: 0, scale: 0.9, duration: 0.3, onComplete: () => {
            hideEl.classList.remove('active-screen');
            hideEl.classList.add('hidden-screen');
            showEl.classList.remove('hidden-screen');
            showEl.classList.add('active-screen');
            gsap.fromTo(showEl, { opacity: 0, scale: 1.1 }, { opacity: 1, scale: 1, duration: 0.4, ease: "back.out(1.7)" });
        }});
    } else {
        hideEl.classList.remove('active-screen'); hideEl.classList.add('hidden-screen');
        showEl.classList.remove('hidden-screen'); showEl.classList.add('active-screen');
    }
}

// ============ التحكم بفيديوهات الخلفية ============
function reels() { return document.querySelectorAll('.video-background video'); }
function pauseReels() { reels().forEach(v => v.pause()); }
function playReels() { reels().forEach(v => { const p = v.play(); if (p && p.catch) p.catch(() => {}); }); }

function startCategories() {
    switchScreen(homeScreen, categoriesScreen);
    pauseReels();
}

function goBackToHome() {
    session++;
    clearInterval(countdown);
    activePool = [];
    switchScreen(questionScreen, homeScreen);
    playReels();
}

// ============ توليد الأسئلة من الذكاء الاصطناعي ============
async function fetchQuestionsFromAI(catId, categoryPrompt, level) {
    let levelDesc = "متوسطة";
    if (level === 'easy') levelDesc = "سهلة جداً ومباشرة لمعلومات عامة";
    if (level === 'hard') levelDesc = "صعبة، دقيقة ومحترفة للتحدي";

    let strictScope = "";
    if (catId === 'arab') {
        strictScope = "تحذير شديد: الأسئلة هنا يجب أن تخص العرب والشرق الأوسط فقط بنسبة 100%. يُمنع منعاً باتاً ذكر أي دولة أجنبية أو أوروبية.";
    } else if (catId === 'iraq') {
        strictScope = "تحذير: الأسئلة تخص العراق فقط (تاريخ، محافظات، شخصيات).";
    } else if (catId === 'sport') {
        strictScope = "يجب أن تكون المعلومات الرياضية دقيقة 100% (مثال: اليابان هي من فازت بكأس آسيا 2004 وليس قطر). راجع معلوماتك قبل توليد السؤال.";
    }

    const promptText = `أنت محكم مسابقات تلفزيونية صارم ودقيق جداً.
قم بتوليد 6 أسئلة مسابقات فريدة، مستواها (${levelDesc}) وتخص حصراً المجال التالي: (${categoryPrompt}).
${strictScope}
تعليمات حتمية:
1. السؤال يجب أن يكون بمعلومة جديدة تماماً، وممنوع التكرار.${recentUsed(catId).length ? "\nهذه الأسئلة سُئلت سابقاً، لا تكررها ولا تسأل عن نفس المعلومة:\n" + recentUsed(catId).join("\n") : ""}
2. الإجابة يجب أن تكون قطعية، دقيقة تاريخياً، وقصيرة جداً (كلمة أو كلمتين كحد أقصى).
3. أرجع النتيجة حصراً بصيغة JSON على شكل: {"questions":[{"q":"السؤال","a":"الجواب"}, ...]} بدون أي نص خارج الـ JSON.`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(API_URL, {
            method: "POST",
            signal: ctrl.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: GROQ_MODEL,
                temperature: 0.7,
                max_tokens: 1500,
                response_format: { type: "json_object" },
                messages: [
                    { role: "system", content: "أنت محكّم مسابقات دقيق. ترد دائماً بـ JSON صالح فقط، بدون أي شرح أو نص إضافي." },
                    { role: "user", content: promptText }
                ]
            })
        });

        clearTimeout(timer);
        if (!res.ok) {
            const errText = await res.text();
            console.error("Worker/Groq HTTP Error:", res.status, errText);
            return [];
        }
        const data = await res.json();
        if (data.error) {
            console.error("Groq API Error:", data.error);
            return [];
        }

        const rawText = data.choices?.[0]?.message?.content || "";
        const aiText = rawText.replace(/```json|```/gi, "").trim();
        let parsed = JSON.parse(aiText);

        if (!Array.isArray(parsed)) {
            parsed = parsed.questions || parsed.items || Object.values(parsed).find(Array.isArray);
        }
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(item => item && item.q && item.a && !isUsed(catId, item.q));
    } catch (error) {
        clearTimeout(timer);
        console.error("Fetch Error:", error);
        return [];
    }
}

function selectCategory(catId) {
    session++;
    currentCat = catId;
    currentLevel = 'easy';
    document.getElementById('categoryName').innerText = categories[catId].title;
    switchScreen(categoriesScreen, questionScreen);
    activePool = [];
    playNext();
}

async function playNext() {
    clearInterval(countdown);
    const mySession = session;

    const qText = document.getElementById('qText');
    const aText = document.getElementById('aText');
    const nextBtn = document.getElementById('nextBtn');
    const timerBox = document.getElementById('timerBox');
    const timerCircle = document.getElementById('timerProgress');
    const timeText = document.getElementById('timeText');

    aText.style.display = 'none';
    nextBtn.style.display = 'none';
    timerCircle.style.strokeDashoffset = 0;
    timerCircle.style.stroke = "var(--primary)";

    if (activePool.length === 0) {
        timerBox.style.display = 'none';
        qText.innerHTML = "جاري تحضير أسئلة حصرية ودقيقة بالذكاء الاصطناعي 🤖<br><span style='font-size:1.2rem; color:var(--primary); font-weight:300;'>استعدوا يا أبطال...</span>";

        const fetchedCat = currentCat;
        const pool = await fetchQuestionsFromAI(currentCat, categories[currentCat].prompt, currentLevel);

        if (mySession !== session || fetchedCat !== currentCat) return;
        activePool = pool;

        if (activePool.length === 0) {
            qText.innerHTML = "تعذّر جلب الأسئلة من الذكاء الاصطناعي حالياً.<br><span style='font-size:1.1rem; color:var(--primary);'>تحقق من المفتاح أو اسم الموديل ثم أعد المحاولة.</span>";
            nextBtn.innerHTML = 'إعادة المحاولة <i class="fas fa-redo"></i>';
            nextBtn.style.display = 'block';
            return;
        }
        nextBtn.innerHTML = 'السؤال التالي <i class="fas fa-forward"></i>';

        if (currentLevel === 'easy') currentLevel = 'medium';
        else if (currentLevel === 'medium') currentLevel = 'hard';
        else currentLevel = 'easy';
    }

    const currentQ = activePool.pop();
    markUsed(currentCat, currentQ.q);
    timerBox.style.display = 'block';

    if (typeof gsap !== "undefined") gsap.fromTo(qText, { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5 });

    qText.innerText = currentQ.q;
    aText.innerText = currentQ.a;

    let timeLeft = TIME_LIMIT;
    timeText.innerText = timeLeft;
    timeText.style.color = "var(--primary)";

    countdown = setInterval(() => {
        timeLeft--;
        timeText.innerText = timeLeft;

        const offset = dashArray - (timeLeft / TIME_LIMIT) * dashArray;
        timerCircle.style.strokeDashoffset = offset;

        if (timeLeft <= 3) {
            timerCircle.style.stroke = "#d32f2f";
            timeText.style.color = "#d32f2f";
            if (typeof gsap !== "undefined") gsap.fromTo(timeText, { scale: 1.5 }, { scale: 1, duration: 0.3 });
        }

        if (timeLeft <= 0) {
            clearInterval(countdown);
            showAnswer();
        }
    }, 1000);
}

function showAnswer() {
    const aText = document.getElementById('aText');
    const nextBtn = document.getElementById('nextBtn');
    aText.style.display = 'block';
    nextBtn.style.display = 'block';
    if (typeof gsap !== "undefined") {
        gsap.fromTo(aText, { scale: 0.5, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: "back.out(1.7)" });
    }
    if (typeof confetti !== "undefined") {
        confetti({ particleCount: 80, spread: 70, origin: { y: 0.7 } });
    }
}