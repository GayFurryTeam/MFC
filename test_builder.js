const { ContainerBuilder, TextDisplayBuilder } = require('discord.js');
try {
  new ContainerBuilder().addTextDisplayComponents(td => td.setContent('test'));
  console.log('success');
} catch(e) {
  console.error(e.stack);
}
