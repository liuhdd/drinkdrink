import jsQR from 'jsqr';
// 只在明确点击扫描时启动摄像头，不上传画面。 / Local-only QR camera scan on explicit interaction.
export class Scanner {
  private stream:MediaStream|null=null;
  private frame:number|null=null;
  private generation=0;
  async start(video:HTMLVideoElement,onCode:(code:string)=>void,onError:(message:string)=>void):Promise<void>{
    this.stop();const generation=++this.generation;
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error('当前浏览器无法访问摄像头，请粘贴配对码');
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if(generation!==this.generation){stream.getTracks().forEach(track=>track.stop());return;}
      this.stream=stream;video.srcObject=stream;await video.play();
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
      if(!ctx)throw new Error('无法读取二维码画面');
      const tick=()=>{
        if(generation!==this.generation)return;
        if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
          const scale=Math.min(1,720/video.videoWidth);canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
          ctx.drawImage(video,0,0,canvas.width,canvas.height);
          const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
          const decoded=jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});
          if(decoded){this.stop();video.srcObject=null;onCode(decoded.data);return;}
        }
        this.frame=requestAnimationFrame(tick);
      };
      tick();
    }catch(error){if(generation===this.generation){this.stop();onError(error instanceof Error?error.message:'摄像头不可用，请粘贴配对码');}}
  }
  stop():void{
    this.generation++;if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;
    this.stream?.getTracks().forEach(track=>track.stop());this.stream=null;
  }
}
