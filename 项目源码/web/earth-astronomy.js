/* Earth-fixed Sun direction. Approximate solar coordinates and sidereal time: U.S. Naval Observatory. */
function earthSunDirection(epochMs = Date.now()) {
  const rad = Math.PI / 180;
  const days = epochMs / 86400000 + 2440587.5 - 2451545;
  const anomaly = (357.529 + 0.98560028 * days) * rad;
  const mean = 280.459 + 0.98564736 * days;
  const ecliptic = (mean + 1.915 * Math.sin(anomaly) + 0.020 * Math.sin(2 * anomaly)) * rad;
  const tilt = (23.439 - 0.00000036 * days) * rad;
  const rightAscension = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic));
  const latitude = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
  const midnight = Math.floor(days + 0.5) - 0.5;
  const hours = (days - midnight) * 24;
  const greenwich = (6.697375 + 0.065709824279 * midnight + 1.0027379 * hours) * 15;
  const longitude = rightAscension - (greenwich % 360) * rad;
  return [Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude)];
}

/* A fixed celestial sphere follows the globe camera, independently of map zoom. */
function createEarthBackdrop(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'earth-space';
  canvas.setAttribute('aria-hidden','true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  host.prepend(canvas);

  let seed = 941023;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  function direction(azimuth, elevation, tilt = 0) {
    const x = Math.cos(elevation) * Math.cos(azimuth);
    const y = Math.sin(elevation);
    const z = Math.cos(elevation) * Math.sin(azimuth);
    return [x, y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)];
  }

  const starColors = ['195,215,246','225,238,255','231,224,244','179,208,239'];
  const stars = Array.from({length:4900}, () => {
    const point = direction(random() * Math.PI * 2, Math.asin(random() * 2 - 1));
    const brightness = random() ** 4;
    return {
      point,
      radius: 0.32 + brightness ** 2 * 1.22,
      color: 'rgba(' + starColors[Math.floor(random()*starColors.length)] + ',' + (0.16 + brightness * 0.7) + ')',
      sparkle: brightness > 0.98
    };
  });

  const tilt = 0.72;
  const bandPoint = width => {
    const azimuth = random() * Math.PI * 2;
    const ripple = 0.11 * Math.cos(2 * azimuth + 0.9) + 0.06 * Math.sin(5 * azimuth);
    const scatter = (random() + random() + random() - 1.5) * width;
    return direction(azimuth, ripple + scatter, tilt);
  };

  const dustColors = ['122,158,211','147,128,199','199,164,161'];
  const dust = Array.from({length:1850}, () => {
    const point = bandPoint(0.76);
    const color = dustColors[Math.floor(random()*dustColors.length)];
    return { point, radius:0.32 + random()*0.45, color:'rgba('+color+','+(0.11+random()*0.31)+')',sparkle:false };
  });

  function hazeBrush(color) {
    const brush = document.createElement('canvas');
    brush.width = brush.height = 128;
    const painter = brush.getContext('2d');
    const glow = painter.createRadialGradient(64,64,0,64,64,64);
    glow.addColorStop(0,'rgba('+color+',0.22)');
    glow.addColorStop(0.38,'rgba('+color+',0.10)');
    glow.addColorStop(0.73,'rgba('+color+',0.035)');
    glow.addColorStop(1,'rgba('+color+',0)');
    painter.fillStyle = glow;
    painter.fillRect(0,0,128,128);
    return brush;
  }

  const brushes = ['61,85,140','99,73,140','128,92,102'].map(hazeBrush);
  const haze = Array.from({length:95}, () => ({
    point:bandPoint(0.53),
    brush:brushes[Math.floor(random()*brushes.length)],
    size:0.11+random()*0.22,
    oval:0.38+random()*0.45,
    angle:-0.78+random()*1.3,
    opacity:0.28+random()*0.52
  }));

  let previous = '';
  return {
    paint({ w, h, dpr, latitude, longitude }) {
      const scale = Math.min(1.5,dpr);
      const key = [w,h,scale,latitude,longitude].join('/');
      if (key === previous) return;
      previous = key;
      const width = Math.round(w * scale), height = Math.round(h * scale);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.setTransform(scale,0,0,scale,0,0);
      ctx.clearRect(0,0,w,h);
      const [ex,,ez,nx,ny,nz,fx,fy,fz] = earthCamera(latitude,longitude);
      const horizon = h * 0.84;
      const cx = w * 0.5, cy = h * 0.5;

      function paintPoints(points) {
        for (const {point, radius, color, sparkle} of points) {
          const [a,b,c] = point;
          const z = fx*a+fy*b+fz*c;
          if (z <= 0.13) continue;
          const unit = horizon/z;
          const x = cx+(ex*a+ez*c)*unit;
          const y = cy-(nx*a+ny*b+nz*c)*unit;
          if (x < -5 || x > w+5 || y < -5 || y > h+5) continue;
          ctx.fillStyle = color;
          if (radius < 0.85) ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
          else {
            ctx.beginPath();
            ctx.arc(x,y,radius,0,Math.PI*2);
            ctx.fill();
          }
          if (sparkle) {
            ctx.globalAlpha = 0.42;
            ctx.fillRect(x-2.8,y-0.25,5.6,0.5);
            ctx.fillRect(x-0.25,y-2.8,0.5,5.6);
            ctx.globalAlpha = 1;
          }
        }
      }

      for (const {point, brush, size, oval, angle, opacity} of haze) {
        const [a,b,c] = point;
        const z = fx*a+fy*b+fz*c;
        if (z <= 0.20) continue;
        const unit = horizon/z;
        const x = cx+(ex*a+ez*c)*unit;
        const y = cy-(nx*a+ny*b+nz*c)*unit;
        const radius = size * h / Math.sqrt(z);
        if (x < -radius || x > w+radius || y < -radius || y > h+radius) continue;
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(angle);
        ctx.globalAlpha = opacity;
        ctx.drawImage(brush,-radius,-radius*oval,2*radius,2*radius*oval);
        ctx.restore();
      }
      paintPoints(dust);
      paintPoints(stars);
    }
  };
}

