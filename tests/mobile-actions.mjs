// Exercise the visible controls with each suite's usual tap or mouse gesture.
// Check the expected layout instead of skipping a missing or obscured opener.
export function mobileActions(page,press){
  const compact=()=>{
    const {width,height}=page.viewportSize();
    return width<=900||(width<=960&&height<=500);
  };
  const open=async panel=>{
    if(!compact())return;
    await press('open'+panel);
    await page.locator('#close'+panel).waitFor({state:'visible'});
  };
  const close=async panel=>{
    if(!compact())return;
    await press('close'+panel);
    await page.locator('#close'+panel).waitFor({state:'hidden'});
  };
  return {
    openSettings:()=>open('Settings'),
    closeSettings:()=>close('Settings'),
    async setting(id){
      await open('Settings');
      await press(id);
      await close('Settings');
    },
    async tool(id){
      await open('Tools');
      await press(id);
      if(compact())await page.locator('#closeTools').waitFor({state:'hidden'});
    }
  };
}
