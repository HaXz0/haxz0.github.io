const diagram = document.querySelector('#web-demo');
const canvas = diagram?.querySelector('canvas');
const context = canvas?.getContext('2d');

if (context) {
  const centre = { x: 360, y: 145 };
  const corners = [
    { x: 92, y: 72 }, { x: 270, y: 20 }, { x: 500, y: 29 },
    { x: 631, y: 91 }, { x: 550, y: 263 }, { x: 310, y: 270 }, { x: 116, y: 230 }
  ];
  const origins = { left: corners[0], right: corners[3] };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const buttons = [...diagram.querySelectorAll('button[data-strand]')];
  const status = diagram.querySelector('[role="status"]');
  let frame;

  function interpolate(start, end, amount) {
    return { x: start.x + (end.x - start.x) * amount, y: start.y + (end.y - start.y) * amount };
  }

  function line(points, color, width, closed = false) {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) context.lineTo(point.x, point.y);
    if (closed) context.closePath();
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }

  function dot(point, radius, color) {
    context.beginPath();
    context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
  }

  function draw(strand, progress = 0) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const corner of corners) line([centre, corner], '#788873', 1.2);
    for (const scale of [0.24, 0.43, 0.62, 0.81, 1]) {
      line(corners.map(corner => interpolate(centre, corner, scale)), '#61725e', 1.25, true);
    }
    for (const origin of Object.values(origins)) dot(origin, 5, '#d7e2bb');
    if (strand) {
      const start = origins[strand];
      const pulse = interpolate(start, centre, progress);
      line([start, centre], '#d9ef95', 2.5);
      dot(start, 5, '#d9ef95');
      dot(pulse, 7, '#fff1aa');
    }
    dot(centre, 10, strand && progress === 1 ? '#d9ef95' : '#f5f2e9');
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const strand = button.dataset.strand;
      cancelAnimationFrame(frame);
      for (const control of buttons) control.setAttribute('aria-pressed', String(control === button));
      const arrived = () => {
        status.textContent = `The Weaver detected a vibration from the ${strand} strand.`;
      };
      if (reducedMotion.matches) {
        draw(strand, 1);
        arrived();
        return;
      }

      status.textContent = `Vibration travelling along the ${strand} strand.`;
      const start = performance.now();
      const animate = now => {
        const progress = Math.max(0, Math.min(1, (now - start) / 650));
        draw(strand, progress);
        if (progress === 1) arrived();
        else frame = requestAnimationFrame(animate);
      };
      frame = requestAnimationFrame(animate);
    });
  }

  draw();
  diagram.hidden = false;
}
