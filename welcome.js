const welcomeText = document.getElementById('welcomeText');
const greetings = ["مرحباً", "Hello"];
let currentIndex = 0;

const greetingInterval = setInterval(() => {
    currentIndex++;
    if (currentIndex >= greetings.length) {
        clearInterval(greetingInterval);
        window.location.href = "quiz.html"; 
    } else {
        // إعادة تشغيل الأنيميشن بسلاسة للكلمة الثانية
        welcomeText.style.animation = 'none';
        welcomeText.offsetHeight; // إجبار المتصفح على إعادة الحساب
        welcomeText.innerText = greetings[currentIndex];
        welcomeText.style.animation = 'fadeInOut 3s ease-in-out forwards';
    }
}, 3000);