// ============================
// remind.me – Scripts
// ============================

document.addEventListener('DOMContentLoaded', () => {
  // Navbar scroll effect
  const navbar = document.getElementById('navbar');
  let lastScroll = 0;
  
  window.addEventListener('scroll', () => {
    const currentScroll = window.pageYOffset;
    if (currentScroll > 50) {
      navbar.classList.add('scrolled');
    } else {
      navbar.classList.remove('scrolled');
    }
    lastScroll = currentScroll;
  });

  // Mobile menu toggle
  const mobileToggle = document.getElementById('mobileToggle');
  const navLinks = document.getElementById('navLinks');
  
  if (mobileToggle) {
    mobileToggle.addEventListener('click', () => {
      navLinks.classList.toggle('mobile-open');
      mobileToggle.classList.toggle('active');
    });
  }

  // FAQ Accordion
  const faqItems = document.querySelectorAll('.faq-item');
  
  faqItems.forEach(item => {
    const question = item.querySelector('.faq-question');
    question.addEventListener('click', () => {
      const isActive = item.classList.contains('active');
      faqItems.forEach(i => i.classList.remove('active'));
      if (!isActive) {
        item.classList.add('active');
      }
    });
  });

  // Counter animation (Intersection Observer)
  const counters = document.querySelectorAll('.counter');
  const statsSection = document.querySelector('.stats');
  let countersAnimated = false;

  const animateCounters = () => {
    if (countersAnimated) return;
    countersAnimated = true;
    
    counters.forEach(counter => {
      const target = parseInt(counter.closest('.stat').dataset.target);
      if (target === 0) return;
      
      const duration = 2000;
      const increment = target / (duration / 16);
      let current = 0;
      
      const timer = setInterval(() => {
        current += increment;
        if (current >= target) {
          counter.textContent = target;
          clearInterval(timer);
        } else {
          counter.textContent = Math.floor(current);
        }
      }, 16);
    });
  };

  if (statsSection) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          animateCounters();
        }
      });
    }, { threshold: 0.3 });
    
    observer.observe(statsSection);
  }

  // Smooth scroll for anchor links
  document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function (e) {
      e.preventDefault();
      const target = document.querySelector(this.getAttribute('href'));
      if (target) {
        const navHeight = navbar.offsetHeight;
        const targetPos = target.getBoundingClientRect().top + window.pageYOffset - navHeight - 20;
        
        window.scrollTo({
          top: targetPos,
          behavior: 'smooth'
        });
        
        // Close mobile menu
        if (navLinks) navLinks.classList.remove('mobile-open');
        mobileToggle?.classList.remove('active');
      }
    });
  });

  // CTA Form – Real API Registration
  const ctaForm = document.getElementById('ctaForm');
  if (ctaForm) {
    ctaForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      
      const name = document.getElementById('ctaName').value;
      const praxis = document.getElementById('ctaPraxis').value;
      const email = document.getElementById('ctaEmail').value;
      const phone = document.getElementById('ctaPhone').value;
      
      const submitBtn = document.getElementById('ctaSubmit');
      const originalText = submitBtn.innerHTML;
      
      submitBtn.innerHTML = '<span style="display:inline-flex;align-items:center;gap:8px;"><svg width="16" height="16" viewBox="0 0 24 24" style="animation:spin 1s linear infinite;"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" fill="none" stroke-dasharray="30 70" stroke-linecap="round"/></svg> Wird erstellt...</span>';
      submitBtn.disabled = true;

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            practiceName: praxis,
            email: email,
            phone: phone,
            password: 'Praxis2026!' // Default password for CTA signups
          })
        });

        const data = await res.json();

        if (!res.ok) {
          if (data.error && data.error.includes('bereits registriert')) {
            // Already registered → redirect to login
            submitBtn.innerHTML = '✅ Konto existiert bereits. Weiterleitung...';
            submitBtn.style.background = 'linear-gradient(135deg, #FDCB6E, #E17055)';
            setTimeout(() => { window.location.href = 'login.html'; }, 1500);
            return;
          }
          throw new Error(data.error || 'Registrierung fehlgeschlagen.');
        }

        // Success → store token and redirect to dashboard with tour
        localStorage.setItem('remindme_token', data.token);
        localStorage.setItem('remindme_practice', JSON.stringify(data.practice));

        submitBtn.innerHTML = '✅ Willkommen! Leite zum Dashboard weiter...';
        submitBtn.style.background = 'linear-gradient(135deg, #00B894, #00D2D3)';
        
        setTimeout(() => {
          window.location.href = 'dashboard.html?tour=1';
        }, 1000);
      } catch (err) {
        submitBtn.innerHTML = '❌ ' + err.message;
        submitBtn.style.background = 'linear-gradient(135deg, #FF6B6B, #E17055)';
        submitBtn.disabled = false;
        
        setTimeout(() => {
          submitBtn.innerHTML = originalText;
          submitBtn.style.background = '';
        }, 3000);
      }
    });
  }

  // Scroll-triggered animations
  const animateOnScroll = () => {
    const elements = document.querySelectorAll('.step, .feature-card, .price-card, .calc-card');
    
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry, index) => {
        if (entry.isIntersecting) {
          entry.target.style.opacity = '0';
          entry.target.style.transform = 'translateY(30px)';
          
          setTimeout(() => {
            entry.target.style.transition = 'all 0.6s cubic-bezier(0.4, 0, 0.2, 1)';
            entry.target.style.opacity = '1';
            entry.target.style.transform = 'translateY(0)';
          }, index * 100);
          
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    
    elements.forEach(el => observer.observe(el));
  };

  animateOnScroll();

  // Parallax for hero shapes
  window.addEventListener('mousemove', (e) => {
    const shapes = document.querySelectorAll('.shape');
    const x = (e.clientX / window.innerWidth - 0.5) * 2;
    const y = (e.clientY / window.innerHeight - 0.5) * 2;
    
    shapes.forEach((shape, i) => {
      const speed = (i + 1) * 8;
      shape.style.transform = `translate(${x * speed}px, ${y * speed}px)`;
    });
  });
});
