if (document?.getElementById('duty-xp-bonuses')) {
} else {
    const users = game.users.filter(user => user.hasPlayerOwner && user.active);
    const formHtml = [];
    formHtml.push(`
<form id="duty-xp-bonuses">
    <div class="form-group">
        <label>Request User</label>
        <select id="request-user-select">
`);

    users.forEach(user => {
                    formHtml.push(`
            <option value="${user.id}">${user.name}</option>
               `);
    });

    formHtml.push(`
        </select>
    </div>

    <div class="form-group">
        <label>Caller User</label>
        <select id="caller-user-select">
`);

users.forEach(user => {
    formHtml.push(`
            <option value="${user.id}">${user.name}</option>
    `);
});

formHtml.push(`
    </select>
</div>

<div class="form-group">
    <label>Mapper User</label>
        <select id="mapper-user-select">
`);

users.forEach(user => {
    formHtml.push(`
            <option value="${user.id}">${user.name}</option>
    `);
});

formHtml.push(`
        </select>
    </div>
`);

formHtml.push(`
</form>
`);

    const { DialogV2 } = foundry.applications.api;
    const dialog = new DialogV2({
        classes: ["ose", "dialog"],
        position: { width: 400, height: "auto" },
        window: { title: "Duty XP Bonuses" },
        content: formHtml.join('\n'),
        buttons: [
            {
                action: "calculate",
                label: "Apply Bonuses",
                default: true,
                callback: async (event, button, dialog) => {
                    const root = dialog.element;
                    const requestUserSelectElement = root.querySelector('#request-user-select');
                    const callerUserSelectElement = root.querySelector('#caller-user-select');
                    const mapperUserSelectElement = root.querySelector('#mapper-user-select');
                    const selectedPlayersSet = new Set([
                        requestUserSelectElement.options[requestUserSelectElement.selectedIndex]?.text,
                        callerUserSelectElement.options[callerUserSelectElement.selectedIndex]?.text,
                        mapperUserSelectElement.options[mapperUserSelectElement.selectedIndex]?.text
                    ]);
                    
                    const selectedPlayers = [...selectedPlayersSet];
                    const partyActors = game.actors.filter(actor => actor.flags.ose?.party === true && !actor.system.retainer?.enabled && actor.system.details.class !== 'Mule');
                    const actorLogs = [];
                    const updates = [];
                    actorLogs.push('<h2>Duty XP Report</h2>');
                    partyActors.forEach(actor => {
                        if (actor.ownership[requestUserSelectElement.value] === 3 || actor.ownership[callerUserSelectElement.value] === 3 || actor.ownership[mapperUserSelectElement.value] === 3) {
                            if (actor.flags.dutyXP !== undefined) {
                                actorLogs.push(`<b>${actor.name}:</b> has already had their XP adjusted for duties ${actor.flags.dutyXP.duties.join(", ")}.`);
                                return;
                            }
                            
                            const origXpBonus = actor.system.details.xp.bonus || 0;

                            const duties = [];
                            if (actor.ownership[requestUserSelectElement.value] === 3) {
                                duties.push('request');
                            }

                            if (actor.ownership[callerUserSelectElement.value] === 3) {
                                duties.push('caller');
                            }

                            if (actor.ownership[mapperUserSelectElement.value] === 3) {
                                duties.push('mapper');
                            }

                            const flagsObj = {
                                dutyXP: {
                                    origXpBonus: origXpBonus,
                                    duties: duties
                                }
                            };

                            const dutiesLength = flagsObj.dutyXP.duties.length;
                            const newXpBonus = origXpBonus + Math.min((dutiesLength || 0) * 5, 5); 
                            const systemObj = {
                                details: {
                                    xp: {
                                        bonus: newXpBonus
                                    }
                                }
                            };

                            updates.push(actor.update({flags: flagsObj, system: systemObj}));
                            actorLogs.push(`<b>${actor.name}:</b> XP bonus updated from ${origXpBonus} to ${newXpBonus} for duty ${duties.join(", ")}.`);
                        }
                    });

                    await Promise.all(updates);

                    if (partyActors.length === 0) {
                        actorLogs.push('No characters in party to update duty XP on.');
                    } else if (actorLogs.length === 1) {
                        actorLogs.push(`No characters in party are owned by the player(s) ${selectedPlayers.join(", ")}.`);
                    }

                    const chatMessage = actorLogs.join('<br/>');
                    await ChatMessage.create({
                        content: chatMessage,
                    });
                }
            },
            {
                action: "close",
                label: "Close"
            }
        ]
    });
    dialog.render({ force: true });
}
