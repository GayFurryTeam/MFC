const { ContainerBuilder } = require('discord.js');
try {
  new ContainerBuilder().addTextDisplayComponents({ type: 10, content: 'test' });
  console.log('success object');
} catch(e) {
  console.error(e.stack);
}
