function detected() {
  return process.execArgv.some(arg =>
    arg.includes('--inspect') ||
    arg.includes('--debug') ||
    arg.includes('--trace-inspect'));
}

function add(a, b) {
  const sum = a + b;
  return sum;
}

if (detected()) {
  console.log('Отладчик обнаружен');
  process.exit(1);
}

console.log(add(20, 22));
